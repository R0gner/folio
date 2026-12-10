package dev.folio.api.mcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.core.model.WriteModels.*;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.WriteService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Native Streamable HTTP MCP Server (JSON-RPC 2.0) at POST /mcp.
 * Dispatches directly into Folio's service layer with zero duplicated business logic.
 */
public class McpRoutes {

    private static final String PROTOCOL_VERSION = "2025-03-26";

    private final ObjectMapper mapper;
    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final CalculationService calculations;
    private final WriteService writeService;
    private final QuoteUpdateService quoteUpdates;
    private final AccountingRulesService accountingRules;

    public McpRoutes(
            ObjectMapper mapper,
            FolioConfig config,
            PortfolioRegistry registry,
            CalculationService calculations,
            WriteService writeService,
            QuoteUpdateService quoteUpdates,
            AccountingRulesService accountingRules) {
        this.mapper = mapper.copy()
            .disable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        this.config = config;
        this.registry = registry;
        this.calculations = calculations;
        this.writeService = writeService;
        this.quoteUpdates = quoteUpdates;
        this.accountingRules = accountingRules;
    }

    public void register(Javalin app) {
        app.post("/mcp", this::handlePost);
        app.get("/mcp", ctx -> {
            ctx.header("Allow", "POST");
            ctx.status(405).result("Method Not Allowed: use POST /mcp for Streamable HTTP JSON-RPC 2.0");
        });
        app.delete("/mcp", ctx -> {
            ctx.header("Allow", "POST");
            ctx.status(405).result("Method Not Allowed: stateless MCP server does not support session DELETE");
        });
    }

    private void handlePost(Context ctx) {
        JsonNode root;
        try {
            root = mapper.readTree(ctx.body());
        } catch (Exception e) {
            writeJsonRpcError(ctx, null, -32700, "Parse error: " + e.getMessage());
            return;
        }
        if (root == null || !root.isObject() || !"2.0".equals(root.path("jsonrpc").asText())) {
            writeJsonRpcError(ctx, root != null ? root.get("id") : null, -32600, "Invalid JSON-RPC 2.0 request");
            return;
        }

        JsonNode id = root.get("id");
        String method = root.path("method").asText("");
        JsonNode params = root.path("params");

        // JSON-RPC notification (no id)
        if (method.startsWith("notifications/") || id == null || id.isNull()) {
            ctx.status(202).result("");
            return;
        }

        try {
            Object result = switch (method) {
                case "initialize" -> handleInitialize(params);
                case "ping" -> Map.of();
                case "tools/list" -> Map.of("tools", buildToolDefinitions());
                case "tools/call" -> handleToolCall(params);
                case "resources/list" -> Map.of("resources", buildResourceList());
                case "resources/read" -> handleResourceRead(params);
                case "prompts/list" -> Map.of("prompts", buildPromptList());
                case "prompts/get" -> handlePromptGet(params);
                default -> throw new MethodNotFoundException("Unknown MCP method: " + method);
            };
            writeJsonRpcResult(ctx, id, result);
        } catch (MethodNotFoundException e) {
            writeJsonRpcError(ctx, id, -32601, e.getMessage());
        } catch (IllegalArgumentException e) {
            writeJsonRpcError(ctx, id, -32602, e.getMessage());
        } catch (Exception e) {
            writeJsonRpcError(ctx, id, -32603, e.getMessage() != null ? e.getMessage() : "Internal MCP error");
        }
    }

    private Map<String, Object> handleInitialize(JsonNode params) {
        String requestedVersion = params != null ? params.path("protocolVersion").asText("") : "";
        String negotiated = "2024-11-05".equals(requestedVersion) ? "2024-11-05" : PROTOCOL_VERSION;
        return Map.of(
            "protocolVersion", negotiated,
            "capabilities", Map.of(
                "tools", Map.of(),
                "resources", Map.of(),
                "prompts", Map.of()
            ),
            "serverInfo", Map.of(
                "name", "folio",
                "version", FolioConfig.VERSION
            )
        );
    }

    private Map<String, Object> handleToolCall(JsonNode params) {
        String name = params != null ? params.path("name").asText("") : "";
        JsonNode args = params != null && params.has("arguments") ? params.get("arguments") : mapper.createObjectNode();

        try {
            Object payload = dispatchTool(name, args);
            String jsonText = mapper.writeValueAsString(payload);
            return Map.of(
                "content", List.of(Map.of("type", "text", "text", jsonText)),
                "isError", false
            );
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            return Map.of(
                "content", List.of(Map.of("type", "text", "text", "Error executing " + name + ": " + msg)),
                "isError", true
            );
        }
    }

    private Object dispatchTool(String name, JsonNode args) throws Exception {
        return switch (name) {
            case "folio_list_files" -> Map.of("files", registry.listFiles());
            case "folio_list_accounts" -> calculations.getAccounts(
                reqStr(args, "fileId"), optDate(args, "asOf"), optStr(args, "currency"));
            case "folio_list_holdings" -> calculations.getHoldings(
                reqStr(args, "fileId"), optStr(args, "filter"), optDate(args, "asOf"),
                optStr(args, "currency"), optBool(args, "includeClosed", false));
            case "folio_get_overview" -> calculations.getOverview(
                reqStr(args, "fileId"), optStr(args, "filter"), optDate(args, "from"),
                optDate(args, "to"), optStr(args, "currency"));
            case "folio_list_transactions" -> calculations.getTransactions(
                reqStr(args, "fileId"), optStr(args, "filter"), optDate(args, "from"), optDate(args, "to"),
                optStr(args, "currency"), optTypes(args, "type"), optStr(args, "securityUuid"),
                optStr(args, "search"), optStr(args, "sortBy", "date"), optStr(args, "sortDir", "desc"),
                optInt(args, "limit", 100), optInt(args, "offset", 0));
            case "folio_list_trades" -> calculations.getTrades(
                reqStr(args, "fileId"), optStr(args, "filter"), optStr(args, "currency"),
                optStr(args, "status", "all"), optStr(args, "security"),
                optStr(args, "sortBy", "entryDate"), optStr(args, "sortDir", "desc"));
            case "folio_search_securities" -> writeService.searchSecurities(reqStr(args, "query"));
            case "folio_list_backups" -> Map.of("fileId", reqStr(args, "fileId"),
                "backups", writeService.listBackups(reqStr(args, "fileId")));
            case "folio_get_audit_log" -> writeService.listAudit(
                reqStr(args, "fileId"), optInt(args, "limit", 50));
            case "folio_get_accounting_rules" -> writeService.getAccountingRules(reqStr(args, "fileId"));
            case "folio_create_instrument" -> {
                String fileId = reqStr(args, "fileId");
                CreateInstrumentRequest req = mapper.treeToValue(args, CreateInstrumentRequest.class);
                if (req.source() == null || req.source().isBlank()) {
                    req = new CreateInstrumentRequest(req.name(), req.isin(), req.wkn(), req.ticker(),
                        req.currency(), req.feed(), req.feedUrl(), req.note(), req.fetchQuotes(), "mcp");
                }
                yield writeService.createInstrument(fileId, req);
            }
            case "folio_update_instrument" -> {
                String fileId = reqStr(args, "fileId");
                String uuid = reqStr(args, "uuid");
                PatchInstrumentRequest req = mapper.treeToValue(args, PatchInstrumentRequest.class);
                if (req.source() == null || req.source().isBlank()) {
                    req = new PatchInstrumentRequest(req.name(), req.isin(), req.wkn(), req.ticker(),
                        req.currency(), req.feed(), req.feedUrl(), req.note(), req.retired(), req.fetchQuotes(), "mcp");
                }
                yield writeService.patchInstrument(fileId, uuid, req);
            }
            case "folio_create_transactions" -> {
                String fileId = reqStr(args, "fileId");
                BatchTransactionRequest req = mapper.treeToValue(args, BatchTransactionRequest.class);
                if (req.source() == null || req.source().isBlank()) {
                    req = new BatchTransactionRequest(req.dryRun(), req.skipDuplicates(), "mcp", req.transactions());
                }
                yield writeService.createTransactions(fileId, req, null);
            }
            case "folio_delete_transaction" -> writeService.deleteTransaction(
                reqStr(args, "fileId"), reqStr(args, "uuid"), optStr(args, "source", "mcp"));
            case "folio_reconcile_portfolio" -> {
                String fileId = reqStr(args, "fileId");
                ReconcileRequest req = mapper.treeToValue(args, ReconcileRequest.class);
                yield writeService.reconcile(fileId, req);
            }
            case "folio_refresh_quotes" -> quoteUpdates.refreshFile(reqStr(args, "fileId"));
            case "folio_restore_backup" -> writeService.restoreBackup(
                reqStr(args, "fileId"), reqStr(args, "backupId"), optStr(args, "source", "mcp"));
            default -> throw new IllegalArgumentException("Unknown tool: " + name);
        };
    }

    private List<Map<String, Object>> buildResourceList() {
        List<Map<String, Object>> resources = new ArrayList<>();
        resources.add(Map.of(
            "uri", "folio://accounting-rules",
            "name", "Folio Global Accounting Rules",
            "description", "Global or default accounting guidelines for broker sync agents.",
            "mimeType", "text/markdown"
        ));
        for (PortfolioRegistry.FileSummary f : registry.listFiles()) {
            resources.add(Map.of(
                "uri", "folio://files/" + f.id() + "/accounting-rules",
                "name", "Accounting Rules (" + f.name() + ")",
                "description", "Per-file accounting guidelines for portfolio '" + f.id() + "'.",
                "mimeType", "text/markdown"
            ));
        }
        return resources;
    }

    private Map<String, Object> handleResourceRead(JsonNode params) throws Exception {
        String uri = params != null ? params.path("uri").asText("") : "";
        if ("folio://accounting-rules".equals(uri)) {
            var rules = accountingRules.getRules("default");
            return Map.of("contents", List.of(Map.of(
                "uri", uri, "mimeType", "text/markdown", "text", rules.markdown())));
        }
        if (uri.startsWith("folio://files/") && uri.endsWith("/accounting-rules")) {
            String fileId = uri.substring("folio://files/".length(), uri.length() - "/accounting-rules".length());
            var rules = writeService.getAccountingRules(fileId);
            return Map.of("contents", List.of(Map.of(
                "uri", uri, "mimeType", "text/markdown", "text", rules.markdown())));
        }
        throw new IllegalArgumentException("Unknown resource URI: " + uri);
    }

    private List<Map<String, Object>> buildPromptList() {
        return List.of(Map.of(
            "name", "folio-broker-sync",
            "description", "Deterministic broker-to-Folio sync & reconciliation workflow embedding active accounting rules.",
            "arguments", List.of(
                Map.of("name", "fileId", "description", "Target portfolio file ID (optional)", "required", false),
                Map.of("name", "broker", "description", "Broker name e.g. Scalable Capital, Trading 212 (optional)", "required", false)
            )
        ));
    }

    private Map<String, Object> handlePromptGet(JsonNode params) throws Exception {
        String name = params != null ? params.path("name").asText("") : "";
        if (!"folio-broker-sync".equals(name)) {
            throw new IllegalArgumentException("Unknown prompt: " + name);
        }
        JsonNode args = params != null ? params.path("arguments") : mapper.createObjectNode();
        String fileId = optStr(args, "fileId");
        String broker = optStr(args, "broker", "your broker");
        String rulesText = (fileId != null)
            ? writeService.getAccountingRules(fileId).markdown()
            : accountingRules.getRules("default").markdown();

        String promptText = """
            You are syncing transactions from %s into Folio%s.

            ## Active Accounting Rules
            %s

            ## Mandatory Step-by-Step Workflow
            1. **Inspect Folio State:** Call `folio_list_files`, `folio_list_accounts`, and `folio_list_holdings` to map exact `portfolioUuid`, `accountUuid`, and existing securities.
            2. **Resolve Missing Securities:** For any new ISIN/ticker in broker data, call `folio_search_securities` and `folio_create_instrument` first.
            3. **Mandatory Dry-Run:** Call `folio_create_transactions` with `dryRun: true`, `skipDuplicates: true`, and a deterministic `externalId` on every item. Inspect all `created`, `skippedDuplicates`, and `warnings`.
            4. **Commit Batch:** Only after dry-run is clean, call `folio_create_transactions` with `dryRun: false`. Record the returned `backupId`.
            5. **Mandatory Reconciliation:** Call `folio_reconcile_portfolio` comparing live broker holdings & cash balances against Folio.
            6. **Safety Abort Gate:** If `reconciled === false` (ANY holding or cash discrepancy beyond tolerance) or any transaction is ambiguous, **STOP immediately**, optionally restore `backupId` via `folio_restore_backup`, and ask the human for guidance.
            """.formatted(broker, fileId != null ? " (file `" + fileId + "`)" : "", rulesText);

        return Map.of(
            "description", "Folio broker sync and reconciliation workflow",
            "messages", List.of(Map.of(
                "role", "user",
                "content", Map.of("type", "text", "text", promptText)
            ))
        );
    }

    private List<Map<String, Object>> buildToolDefinitions() {
        List<Map<String, Object>> tools = new ArrayList<>();
        tools.add(tool("folio_list_files", "List all discovered Portfolio Performance files.", objSchema(Map.of(), List.of())));
        tools.add(tool("folio_list_accounts", "List depots (portfolios) and cash accounts in a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "asOf", strProp("ISO date YYYY-MM-DD"), "currency", strProp("ISO currency")), List.of("fileId"))));
        tools.add(tool("folio_list_holdings", "List open (and optionally closed) holdings and cash accounts.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp("all or depot/account UUID"), "includeClosed", boolProp("Include closed positions")), List.of("fileId"))));
        tools.add(tool("folio_get_overview", "Get portfolio KPIs (total value, gain, TTWROR, IRR) and allocation summary.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp("all or UUID"), "from", strProp("Start date"), "to", strProp("End date"), "currency", strProp("ISO currency")), List.of("fileId"))));
        tools.add(tool("folio_list_transactions", "List paginated, filterable, sortable transactions.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "search", strProp("Substring filter"), "type", strProp("Comma-separated types"), "limit", intProp("Page size"), "offset", intProp("Offset")), List.of("fileId"))));
        tools.add(tool("folio_list_trades", "List matched FIFO trades with P&L, return %, IRR, and holding period.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "status", strProp("all|open|closed"), "security", strProp("Security UUID")), List.of("fileId"))));
        tools.add(tool("folio_search_securities", "Search PP Core security providers (Yahoo Finance, Portfolio Report) by ISIN, ticker, or name.",
            objSchema(Map.of("query", strProp("Search query (ISIN, ticker, or name)")), List.of("query"))));
        tools.add(tool("folio_list_backups", "List Pre-Write Snapshot Backups for a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_get_audit_log", "Get recent append-only audit log entries for a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "limit", intProp("Max entries (default 50)")), List.of("fileId"))));
        tools.add(tool("folio_get_accounting_rules", "Read active accounting guidelines markdown for a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_create_instrument", "Create a new security/instrument (with ISIN duplicate check and optional quote fetch).",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "name", strProp("Security name"), "isin", strProp("ISIN"), "ticker", strProp("Ticker"), "currency", strProp("ISO currency"), "feed", strProp("Quote feed ID"), "fetchQuotes", boolProp("Fetch EoD quotes immediately")), List.of("fileId", "name"))));
        tools.add(tool("folio_update_instrument", "Update metadata or quote feed of an existing security.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "uuid", strProp("Security UUID"), "name", strProp("New name"), "isin", strProp("ISIN"), "ticker", strProp("Ticker"), "feed", strProp("Quote feed"), "note", strProp("Note"), "retired", boolProp("Retired flag")), List.of("fileId", "uuid"))));
        tools.add(tool("folio_create_transactions", "Validate (dryRun=true) or atomically commit a batch of transactions with portable [ref:externalId] idempotency.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "dryRun", boolProp("Preview only without mutating"), "skipDuplicates", boolProp("Skip duplicates instead of 409"), "transactions", Map.of("type", "array", "description", "List of transaction objects")), List.of("fileId", "transactions"))));
        tools.add(tool("folio_delete_transaction", "Delete a transaction and its coupled CrossEntry cleanly with Pre-Write Snapshot.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "uuid", strProp("Transaction UUID")), List.of("fileId", "uuid"))));
        tools.add(tool("folio_reconcile_portfolio", "Compare broker-reported holdings and cash balances against Folio.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "portfolioUuid", strProp("Optional depot UUID"), "holdings", Map.of("type", "array"), "cashBalances", Map.of("type", "array")), List.of("fileId"))));
        tools.add(tool("folio_refresh_quotes", "Refresh End-of-Day quotes via configured PP QuoteFeeds.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_restore_backup", "Restore a Pre-Write Snapshot Backup atomically (creates a pre-restore safety snapshot first).",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "backupId", strProp("Backup filename ID")), List.of("fileId", "backupId"))));
        return tools;
    }

    private static Map<String, Object> tool(String name, String desc, Map<String, Object> schema) {
        return Map.of("name", name, "description", desc, "inputSchema", schema);
    }

    private static Map<String, Object> objSchema(Map<String, Object> props, List<String> required) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "object");
        m.put("properties", props);
        if (!required.isEmpty()) m.put("required", required);
        return m;
    }

    private static Map<String, Object> strProp(String desc) { return Map.of("type", "string", "description", desc); }
    private static Map<String, Object> boolProp(String desc) { return Map.of("type", "boolean", "description", desc); }
    private static Map<String, Object> intProp(String desc) { return Map.of("type", "integer", "description", desc); }

    private void writeJsonRpcResult(Context ctx, JsonNode id, Object result) {
        ObjectNode resp = mapper.createObjectNode();
        resp.put("jsonrpc", "2.0");
        resp.set("id", id);
        resp.set("result", mapper.valueToTree(result));
        ctx.status(200).json(resp);
    }

    private void writeJsonRpcError(Context ctx, JsonNode id, int code, String message) {
        ObjectNode resp = mapper.createObjectNode();
        resp.put("jsonrpc", "2.0");
        if (id != null) resp.set("id", id); else resp.putNull("id");
        ObjectNode err = mapper.createObjectNode();
        err.put("code", code);
        err.put("message", message);
        resp.set("error", err);
        ctx.status(200).json(resp);
    }

    private static String reqStr(JsonNode args, String field) {
        String val = optStr(args, field);
        if (val == null) throw new IllegalArgumentException("Missing required argument '" + field + "'");
        return val;
    }

    private static String optStr(JsonNode args, String field) {
        return optStr(args, field, null);
    }

    private static String optStr(JsonNode args, String field, String fallback) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return fallback;
        String s = args.get(field).asText();
        return s.isBlank() ? fallback : s.trim();
    }

    private static LocalDate optDate(JsonNode args, String field) {
        String s = optStr(args, field);
        return s != null ? LocalDate.parse(s) : null;
    }

    private static boolean optBool(JsonNode args, String field, boolean fallback) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return fallback;
        return args.get(field).asBoolean(fallback);
    }

    private static int optInt(JsonNode args, String field, int fallback) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return fallback;
        return args.get(field).asInt(fallback);
    }

    private static Set<String> optTypes(JsonNode args, String field) {
        String s = optStr(args, field);
        if (s == null) return Set.of();
        return java.util.Arrays.stream(s.split(","))
            .map(String::trim).filter(x -> !x.isEmpty())
            .map(x -> x.toUpperCase(Locale.ROOT))
            .collect(java.util.stream.Collectors.toSet());
    }

    private static final class MethodNotFoundException extends RuntimeException {
        MethodNotFoundException(String msg) { super(msg); }
    }
}
