package dev.folio.api.mcp;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.api.QueryParams;
import dev.folio.core.JsonInputErrors;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.ChangeModels.OperationInfo;
import dev.folio.core.model.ChangeModels.OperationsResponse;
import dev.folio.core.model.WriteModels.*;
import dev.folio.core.ops.InstrumentOps;
import dev.folio.core.ops.JsonSchemas;
import dev.folio.core.ops.Operation;
import dev.folio.core.report.TradeQuery;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.WriteService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.HttpResponseException;
import io.javalin.http.HttpStatus;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Native Streamable HTTP MCP Server (JSON-RPC 2.0) at POST /mcp.
 * Dispatches directly into Folio's service layer with zero duplicated business logic.
 */
public class McpRoutes {

    private static final String FILTER_DOC = "all (default), or comma-separated: UUIDs of depots, cash accounts and grouped "
        + "accounts (folio_list_client_filters), several of them together (union), and taxonomy categories as "
        + "'<taxonomyId>:<categoryId>' (categories of one taxonomy OR, different taxonomies AND, all AND the depots/accounts)";


    private static final String PROTOCOL_VERSION = "2025-03-26";

    private final ObjectMapper mapper;
    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final CalculationService calculations;
    private final WriteService writeService;
    private final QuoteUpdateService quoteUpdates;
    private final AccountingRulesService accountingRules;
    private dev.folio.service.NoticeService notices;
    private dev.folio.service.LiveService live;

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

    /** Enables {@code folio_list_notices} (quote sources without credentials, failed refreshes). */
    public McpRoutes withNotices(dev.folio.service.NoticeService notices) {
        this.notices = notices;
        return this;
    }

    /** Enables {@code folio_get_live_quotes}. */
    public McpRoutes withLive(dev.folio.service.LiveService live) {
        this.live = live;
        return this;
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
        } catch (HttpResponseException e) {
            // Javalin refuses bodies over its size limit while reading them: valid JSON, just too large.
            writeJsonRpcError(ctx, null, -32600, e.getStatus() == HttpStatus.CONTENT_TOO_LARGE.getCode()
                ? "Request too large: the JSON-RPC body exceeds the server's 1 MB limit. Import larger files "
                    + "with the REST multipart upload (POST /api/v1/files/{id}/import/csv or /import/pdf)."
                : e.getMessage());
            return;
        } catch (Exception e) {
            writeJsonRpcError(ctx, null, -32700, "Parse error: "
                + (e instanceof JsonProcessingException j ? JsonInputErrors.describe(j) : e.getMessage()));
            return;
        }
        if (root == null || !root.isObject() || !"2.0".equals(root.path("jsonrpc").asText())) {
            writeJsonRpcError(ctx, root != null ? root.get("id") : null, -32600, "Invalid JSON-RPC 2.0 request");
            return;
        }

        JsonNode id = root.get("id");
        String method = root.path("method").asText("");
        JsonNode params = root.path("params");

        // JSON-RPC notification: no "id" member at all ("id": null is a request and gets an answer)
        if (method.startsWith("notifications/") || id == null) {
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
        } catch (IllegalArgumentException | PortfolioNotFoundException e) {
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
        } catch (UnknownToolException e) {
            // An unknown tool is a protocol error (-32602 via handlePost), not a failed tool run.
            throw new IllegalArgumentException(e.getMessage());
        } catch (Exception e) {
            String msg = e instanceof JsonProcessingException j ? JsonInputErrors.describe(j)
                : e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            return Map.of(
                "content", List.of(Map.of("type", "text", "text", "Error executing " + name + ": " + msg)),
                "isError", true
            );
        }
    }

    private Object dispatchTool(String name, JsonNode args) throws Exception {
        return switch (name) {
            case "folio_list_files" -> Map.of("files", registry.listFiles(), "locked", registry.lockedFiles());
            case "folio_list_accounts" -> reports(args).getAccounts(
                reqStr(args, "fileId"), optDate(args, "asOf"), optCurrency(args));
            case "folio_get_ledger" -> calculations.getLedger(
                reqStr(args, "fileId"), reqStr(args, "uuid"), optDate(args, "asOf"), optCurrency(args),
                optInt(args, "limit", 100, 1, QueryParams.MAX_LIMIT), optInt(args, "offset", 0, 0, Integer.MAX_VALUE));
            case "folio_list_holdings" -> reports(args).getHoldings(
                reqStr(args, "fileId"), optStr(args, "filter"), optDate(args, "asOf"),
                optCurrency(args), optBool(args, "includeClosed", false), optStr(args, "groupBy"));
            case "folio_get_overview" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getOverview(
                    reqStr(args, "fileId"), optStr(args, "filter"), range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_transactions" -> {
                QueryParams.Range range = optRange(args);
                yield calculations.getTransactions(
                    reqStr(args, "fileId"), optStr(args, "filter"), range.from(), range.to(),
                    optCurrency(args), optTypes(args, "type"), optStr(args, "securityUuid"), optStr(args, "plan"), optStr(args, "search"),
                    QueryParams.lowerEnum("sortBy", argText(args, "sortBy"), "date", QueryParams.TX_SORT_BY),
                    QueryParams.lowerEnum("sortDir", argText(args, "sortDir"), "desc", QueryParams.SORT_DIR),
                    optInt(args, "limit", 100, 1, QueryParams.MAX_LIMIT), optInt(args, "offset", 0, 0, Integer.MAX_VALUE));
            }
            case "folio_list_trades" -> reports(args).getTrades(
                reqStr(args, "fileId"), optStr(args, "filter"), optCurrency(args), new TradeQuery(
                    QueryParams.lowerEnum("status", argText(args, "status"), "all", QueryParams.TRADE_STATUS),
                    QueryParams.lowerEnum("result", argText(args, "result"), "all", QueryParams.TRADE_RESULT),
                    optStr(args, "search"),
                    optStr(args, "security"),
                    QueryParams.lowerEnum("lots", argText(args, "lots"), "combined", QueryParams.TRADE_LOTS),
                    optStr(args, "groupBy"),
                    QueryParams.exactEnum("sortBy", argText(args, "sortBy"), "entryDate", QueryParams.TRADE_SORT_BY),
                    QueryParams.lowerEnum("sortDir", argText(args, "sortDir"), "desc", QueryParams.SORT_DIR)));
            case "folio_list_instruments" -> calculations.getInstruments(
                reqStr(args, "fileId"), optBool(args, "includeRetired", true));
            case "folio_list_taxonomies" -> reports(args).getTaxonomies(
                reqStr(args, "fileId"), optStr(args, "filter"), optDate(args, "asOf"), optCurrency(args));
            case "folio_get_performance" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getPerformance(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args), List.copyOf(QueryParams.uuids(joined(args, "benchmarks"))));
            }
            case "folio_get_performance_calculation" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getPerformanceCalculation(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_get_monthly_returns" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getMonthlyReturns(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_contributors" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getContributors(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_get_risk" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getRisk(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_get_wealth" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getWealth(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_security_performance" -> {
                QueryParams.Range range = optRange(args);
                String costMethod = QueryParams.lowerEnum("costMethod", argText(args, "costMethod"), "fifo",
                    QueryParams.COST_METHOD_VALUES);
                yield reports(args).getSecurityPerformance(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args), costMethod);
            }
            case "folio_get_instrument" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getInstrumentDetail(reqStr(args, "fileId"), reqStr(args, "uuid"),
                    optStr(args, "filter"), range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_dividends" -> {
                QueryParams.Range range = optRange(args);
                yield calculations.getDividends(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_fees" -> {
                QueryParams.Range range = optRange(args);
                yield calculations.getFees(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_list_taxes" -> {
                QueryParams.Range range = optRange(args);
                yield calculations.getTaxes(reqStr(args, "fileId"), optStr(args, "filter"),
                    range.from(), range.to(), optCurrency(args));
            }
            case "folio_get_rebalancing" -> reports(args).getRebalancing(reqStr(args, "fileId"), reqStr(args, "taxonomyId"),
                optStr(args, "filter"), optDate(args, "asOf"), optCurrency(args),
                QueryParams.amount("amountToInvest", argText(args, "amountToInvest")), optBool(args, "includeNotHeld", true));
            case "folio_export_taxonomies" -> mapper.readTree(
                calculations.exportTaxonomies(reqStr(args, "fileId"), optStr(args, "taxonomyId")).bytes());
            case "folio_get_taxonomy_history" -> {
                QueryParams.Range range = optRange(args);
                yield reports(args).getTaxonomyHistory(reqStr(args, "fileId"), reqStr(args, "taxonomyId"),
                    optStr(args, "filter"), range.from(), range.to(), optCurrency(args));
            }
            case "folio_create_file" -> writeService.createFile(reqStr(args, "name"), optStr(args, "baseCurrency"),
                optStr(args, "format"), optStr(args, "source", "mcp"));
            case "folio_list_watchlists" -> reports(args).getWatchlists(reqStr(args, "fileId"));
            case "folio_list_client_filters" -> calculations.getClientFilters(reqStr(args, "fileId"));
            case "folio_list_reporting_periods" -> calculations.getReportingPeriods(reqStr(args, "fileId"));
            case "folio_list_plans" -> optBool(args, "overview", false)
                ? calculations.getPlansOverview(reqStr(args, "fileId"), optStr(args, "filter"), optCurrency(args))
                : calculations.getPlans(reqStr(args, "fileId"));
            case "folio_list_attributes" -> calculations.getAttributes(reqStr(args, "fileId"));
            case "folio_search_securities" -> writeService.searchSecurities(reqStr(args, "query"),
                optInt(args, "limit", QueryParams.SEARCH_LIMIT, 1, QueryParams.MAX_LIMIT));
            case "folio_get_search_hit" -> writeService.describeSearchHit(reqStr(args, "fileId"), reqStr(args, "key"));
            case "folio_preview_quotes" -> writeService.previewQuotes(reqStr(args, "fileId"), reqStr(args, "offer"));
            case "folio_list_backups" -> Map.of("fileId", reqStr(args, "fileId"),
                "backups", writeService.listBackups(reqStr(args, "fileId")));
            case "folio_get_audit_log" -> writeService.listAudit(reqStr(args, "fileId"),
                optInt(args, "limit", 50, 1, QueryParams.MAX_AUDIT_LIMIT), optInt(args, "offset", 0, 0, Integer.MAX_VALUE));
            case "folio_get_accounting_rules" -> writeService.getAccountingRules(reqStr(args, "fileId"));
            case "folio_save_accounting_rules" -> writeService.saveAccountingRules(
                reqStr(args, "fileId"), reqText(args, "content"), optStr(args, "scope", "file"),
                optStr(args, "expectedVersion", null), optStr(args, "source", "mcp"));
            case "folio_create_instrument" -> writeService.createInstrument(reqStr(args, "fileId"),
                mapper.treeToValue(args, InstrumentOps.CreateInput.class), optStr(args, "source", "mcp"));
            case "folio_update_instrument" -> writeService.patchInstrument(reqStr(args, "fileId"),
                mapper.treeToValue(args, InstrumentOps.UpdateInput.class), optStr(args, "source", "mcp"));
            case "folio_assign_taxonomies" -> {
                String fileId = reqStr(args, "fileId");
                String uuid = reqStr(args, "uuid");
                AssignTaxonomiesRequest req = mapper.treeToValue(args, AssignTaxonomiesRequest.class);
                if (req.source() == null || req.source().isBlank()) {
                    req = new AssignTaxonomiesRequest(req.dryRun(), "mcp", req.assignments());
                }
                yield writeService.assignTaxonomies(fileId, uuid, req, null);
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
            case "folio_test_quote_feed" -> writeService.testQuoteFeed(reqStr(args, "fileId"),
                mapper.treeToValue(args, InstrumentOps.FeedTestInput.class));
            case "folio_describe_operations" -> describeOperations(optStr(args, "op"));
            case "folio_apply_changes" -> {
                ChangesetRequest req = mapper.treeToValue(args, ChangesetRequest.class);
                yield writeService.executor().applyChangeset(reqStr(args, "fileId"), req, null, "mcp");
            }
            case "folio_refresh_quotes" -> quoteUpdates.refreshFile(reqStr(args, "fileId"), "mcp");
            case "folio_list_notices" -> {
                if (notices == null) throw new IllegalArgumentException("Notices are not available.");
                yield notices.list();
            }
            case "folio_get_live_quotes" -> {
                if (live == null) throw new IllegalArgumentException("Live quotes are not available.");
                yield live.report(reqStr(args, "fileId"), optStr(args, "filter"), optCurrency(args),
                    QueryParams.uuids(optStr(args, "securities")), null);
            }
            case "folio_restore_backup" -> writeService.restoreBackup(
                reqStr(args, "fileId"), reqStr(args, "backupId"), optStr(args, "source", "mcp"));
            default -> throw new UnknownToolException(name.isEmpty() ? "Missing tool name" : "Unknown tool: " + name);
        };
    }

    private List<Map<String, Object>> buildResourceList() {
        List<Map<String, Object>> resources = new ArrayList<>();
        resources.add(Map.of(
            "uri", "folio://accounting-rules",
            "name", "Folio Global Accounting Rules",
            "description", "Global accounting rules (saved with scope=global) or the starter template. Rules saved for one file, as the web UI does, are at folio://files/{fileId}/accounting-rules.",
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
        return List.of(
            Map.of(
                "name", "folio-broker-sync",
                "description", "Deterministic broker-to-Folio sync & reconciliation workflow embedding active accounting rules.",
                "arguments", List.of(
                    Map.of("name", "fileId", "description", "Target portfolio file ID (optional)", "required", false),
                    Map.of("name", "broker", "description", "Broker name e.g. Scalable Capital, Trading 212 (optional)", "required", false)
                )
            ),
            Map.of(
                "name", "folio-discover-accounting-rules",
                "description", "Inspect a portfolio's real history, instruments, feeds, and taxonomies to draft personalized accounting rules for user approval.",
                "arguments", List.of(
                    Map.of("name", "fileId", "description", "Target portfolio file ID", "required", true)
                )
            )
        );
    }

    private Map<String, Object> handlePromptGet(JsonNode params) throws Exception {
        String name = params != null ? params.path("name").asText("") : "";
        JsonNode args = params != null ? params.path("arguments") : mapper.createObjectNode();

        if ("folio-discover-accounting-rules".equals(name)) {
            String fileId = reqStr(args, "fileId");
            var currentRules = writeService.getAccountingRules(fileId);
            String discoverText = """
                You are discovering the real-world Portfolio Performance accounting conventions used in Folio file `%s`.

                ## Step-by-Step Discovery Workflow
                1. **Inspect Accounts & Depots:** Call `folio_list_accounts(fileId="%s")` to map all depots, reference accounts, checking accounts, and currencies.
                2. **Inspect All Instruments & Quote Feeds:** Call `folio_list_instruments(fileId="%s", includeRetired=true)` to observe:
                   - Quote providers (`feed`, `feedUrl`, `latestFeed`, `latestFeedUrl`, `feedProperties`) per asset class (stocks/ETFs vs derivatives/warrants vs crypto).
                   - **IMPORTANT for `GENERIC_HTML_TABLE` / `GENERIC-JSON` feeds:** Whenever any security uses `GENERIC_HTML_TABLE` or `GENERIC-JSON`, you MUST inspect its `feedUrl` (and `latestFeedUrl`) and document the concrete **URL pattern** (e.g., `https://www.ariva.de/optionsscheine/<WKN>/historische_kurse`), never just "HTML table" or "JSON".
                   - Exchange ticker suffixes (`.DE`, `.TG`, etc.), identifier completeness (ISIN/WKN/Ticker), naming style, and which taxonomies are actively populated vs ignored.
                3. **Inspect Open & Closed Holdings:** Call `folio_list_holdings(fileId="%s", includeClosed=true)`.
                4. **Sample Historical Transactions:** Call `folio_list_transactions(fileId="%s", limit=200, offset=0)` (and sample older pages across years) to measure exact empirical patterns:
                   - Trade booking ratio (`BUY`/`SELL` vs `DELIVERY_INBOUND`/`DELIVERY_OUTBOUND`) per depot,
                   - Cash funding (`DEPOSIT`/`REMOVAL` vs `TRANSFER`),
                   - Foreign currency & FX conventions,
                   - Dividends/interest booking (kept on cash account vs withdrawn, gross+tax vs net, DRIP),
                   - Taxes & special cases (e.g. German `Vorabpauschale`, `TAX_REFUND`),
                   - Existing note & external-reference patterns.
                5. **Draft Evidence-Based `accounting-rules.md`:** Synthesize a clear, concrete Markdown document covering all 10 categories from the starter template below, citing observed counts/percentages and concrete examples from this file. Flag any inconsistencies or open questions for the user.
                6. **User Approval Gate:** Present the complete draft to the user for review FIRST. **Only after explicit user approval**, call `folio_save_accounting_rules(fileId="%s", content=..., scope="file")` to persist it!

                ## Current Rules / Starter Template Reference
                %s
                """.formatted(fileId, fileId, fileId, fileId, fileId, fileId, currentRules.content());

            return Map.of(
                "description", "Discover and draft evidence-based accounting rules from portfolio history",
                "messages", List.of(Map.of(
                    "role", "user",
                    "content", Map.of("type", "text", "text", discoverText)
                ))
            );
        }

        if (!"folio-broker-sync".equals(name)) {
            throw new IllegalArgumentException("Unknown prompt: " + name);
        }
        String fileId = optStr(args, "fileId");
        String broker = optStr(args, "broker", "your broker");
        var rules = (fileId != null)
            ? writeService.getAccountingRules(fileId)
            : accountingRules.getRules("default");

        String starterNotice = !rules.custom()
            ? """
              > **Note:** No custom `accounting-rules.md` has been saved yet (starter template is active).
              > Inspect existing historical transactions & instruments in this file to match the user's observed conventions,
              > and suggest running the `folio-discover-accounting-rules` prompt afterward to codify them permanently.

              """
            : "";

        String promptText = """
            You are syncing transactions from %s into Folio%s.

            %s## Active Accounting Rules (%s)
            %s

            ## Mandatory Step-by-Step Workflow
            1. **Inspect Folio State:** Call `folio_list_files`, `folio_list_accounts`, `folio_list_instruments`, and `folio_list_holdings` to map exact `portfolioUuid`, `accountUuid`, and existing securities.
            2. **Resolve Missing Accounts & Securities:** If the broker has no cash account or depot in Folio yet, create both in ONE `folio_apply_changes` call (`account.create` with `ref: "$cash"`, then `depot.create` with `referenceAccountUuid: "$cash"`). For any new ISIN/ticker in broker data, call `folio_search_securities`, then `folio_get_search_hit` with the hit's `key`, and create it with `folio_apply_changes` (`instrument.createFromSearch` with the id of a READY offer in the broker's currency). Use `folio_create_instrument` only for a security no source knows.
            3. **Mandatory Dry-Run:** Call `folio_create_transactions` with `dryRun: true`, `skipDuplicates: true`, and a deterministic `externalId` on every item. Inspect all `created`, `skippedDuplicates`, and `warnings`.
            4. **Commit Batch:** Only after dry-run is clean, call `folio_create_transactions` with `dryRun: false`. Record the returned `backupId`.
            5. **Mandatory Reconciliation:** Call `folio_reconcile_portfolio` comparing live broker holdings & cash balances against Folio.
            6. **Safety Abort Gate:** If `reconciled === false` (ANY holding or cash discrepancy beyond tolerance) or any transaction is ambiguous, **STOP immediately**, optionally restore `backupId` via `folio_restore_backup`, and ask the human for guidance.
            """.formatted(broker, fileId != null ? " (file `" + fileId + "`)" : "", starterNotice, rules.source(), rules.content());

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
        tools.add(tool("folio_list_files", "List all discovered Portfolio Performance files. `locked`: password protected files that are not open; only the user can open them in Folio's web UI, never ask for the password.", objSchema(Map.of(), List.of())));
        tools.add(tool("folio_list_accounts", "List depots (portfolios) and cash accounts in a file.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID"), "asOf", strProp("ISO date YYYY-MM-DD"), "currency", strProp("ISO currency")), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_ledger", "Statement of one cash account (balance + transactions with running balance) or depot (current positions + transactions), newest first. Use it to reconcile Folio against a real broker account.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "uuid", strProp("Account or depot UUID from folio_list_accounts"), "asOf", strProp("ISO date YYYY-MM-DD"), "currency", strProp("ISO reporting currency"), "limit", intProp("Page size 1-1000 (default 100)"), "offset", intProp("Rows to skip (default 0)")), List.of("fileId", "uuid"))));
        tools.add(tool("folio_list_holdings", "List open (and optionally closed) holdings and cash accounts.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp(FILTER_DOC), "asOf", strProp("ISO date YYYY-MM-DD (default today)"), "currency", strProp("ISO reporting currency"), "includeClosed", boolProp("Include closed positions"), "groupBy", strProp("Id of a classification (folio_list_taxonomies): adds `grouping`, the positions by its top-level categories")), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_overview", "Get portfolio KPIs (total value, gain, TTWROR, IRR) and allocation summary.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp(FILTER_DOC), "from", strProp(QueryParams.PERIOD_FROM_DOC), "to", strProp("End date"), "currency", strProp("ISO currency")), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_list_transactions", "List paginated, filterable, sortable transactions.",
            objSchema(withProps(periodProps(),
                "from", strProp(QueryParams.LIST_FROM_DOC),
                "type", strProp("Comma-separated transaction types (or an array), e.g. BUY,SELL"),
                "securityUuid", strProp("Only transactions of this security"),
                "plan", strProp("Only bookings of the savings plan with this name (not with a category filter)"),
                "search", strProp("Case-insensitive substring of security name, ISIN, depot/account or note"),
                "sortBy", enumProp("Sort field (default date)", QueryParams.TX_SORT_BY),
                "sortDir", enumProp("Sort direction (default desc)", QueryParams.SORT_DIR),
                "limit", intProp("Page size 1-1000 (default 100)"),
                "offset", intProp("Rows to skip (default 0)")), List.of("fileId"))));
        tools.add(tool("folio_list_trades", "List matched FIFO trades with P&L, return %, IRR, and holding period.",
            objSchema(withProps(Map.of(),
                "prices", pricesProp(),
                "fileId", strProp("Portfolio file ID"),
                "filter", strProp(FILTER_DOC),
                "currency", strProp("ISO reporting currency"),
                "status", enumProp("Trade status (default all)", QueryParams.TRADE_STATUS),
                "result", enumProp("Only trades with a profit or a loss (default all)", QueryParams.TRADE_RESULT),
                "search", strProp("Text search over security, ticker and depot"),
                "lots", enumProp("separate: every purchase is a trade of its own (default combined)", QueryParams.TRADE_LOTS),
                "groupBy", strProp(QueryParams.TRADE_GROUP_DOC),
                "security", strProp("Security UUID"),
                "sortBy", enumProp("Sort field (default entryDate)", QueryParams.TRADE_SORT_BY),
                "sortDir", enumProp("Sort direction (default desc)", QueryParams.SORT_DIR)), List.of("fileId"))));
        tools.add(tool("folio_list_instruments", "List full metadata for all securities (identifiers, quote feeds, URLs, price counts, taxonomy paths).",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "includeRetired", boolProp("Include retired instruments (default true)")), List.of("fileId"))));
        tools.add(tool("folio_list_taxonomies", "List all taxonomies and full category trees (including empty categories with 0 value) with valid taxonomyId and categoryId values.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp(FILTER_DOC), "asOf", strProp("ISO date"), "currency", strProp("ISO currency")), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_performance", "Performance over a period: TTWROR, IRR, absolute gain, max drawdown, volatility and the daily series, optionally with securities (ETF, index, inflation), accounts, depots or categories to compare with. Same as GET /performance.",
            objSchema(withProps(periodProps(), "prices", pricesProp(), "benchmarks",
                strProp(QueryParams.BENCHMARKS_DOC)), List.of("fileId"))));
        tools.add(tool("folio_get_performance_calculation", "How the initial value of a period became the final value: unrealized and realized gains, earnings, fees, taxes, currency gains and transfers, each with the securities or bookings behind it. Same as GET /performance/calculation.",
            objSchema(withProp(periodProps(), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_monthly_returns", "Returns (TTWROR) per calendar month and year. The first and last month of the period count in full. Same as GET /performance/monthly.",
            objSchema(withProp(periodProps(), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_list_contributors", "Gain and TTWROR of every security in a period, best first, plus the gain that belongs to no security. Same as GET /performance/contributors.",
            objSchema(withProp(periodProps(), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_risk", "Risk of a period: maximum, current and longest drawdown with their dates, longest recovery, volatility, semivolatility, Sharpe ratio with the risk-free rate of the file, highest value, and the drawdown per day. Same as GET /performance/risk.",
            objSchema(withProp(periodProps(), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_get_wealth", "Wealth per day of a period: total value, invested capital, gain, and the running totals of earnings, fees and taxes. One value per entry of `dates`, so ask for a short period. Same as GET /performance/wealth.",
            objSchema(withProp(periodProps(), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_list_security_performance", "Performance, gains, costs and dividend metrics per security in a period (TTWROR, IRR, realized/unrealized gains, dividends, fees, taxes, cost basis, dividend yields), with FIFO or moving-average cost method. Same as GET /performance/securities.",
            objSchema(withProps(periodProps(), "prices", pricesProp(),
                "costMethod", enumProp("Cost basis method: fifo (default) or moving_average", QueryParams.COST_METHOD_VALUES)),
                List.of("fileId"))));
        tools.add(tool("folio_get_instrument", "Everything about one security: master data, position and gains, price history, transactions, events, risk of the holding in the period (maximum and longest drawdown, volatility, semivolatility) and the trading days without a stored quote. Same as GET /instruments/{uuid}.",
            objSchema(withProps(periodProps(), "prices", pricesProp(), "uuid", strProp("Security UUID")), List.of("fileId", "uuid"))));
        tools.add(tool("folio_list_dividends", "Dividends and interest per period, per security, per account and per month/quarter/year. Same as GET /dividends.",
            objSchema(periodProps(), List.of("fileId"))));
        tools.add(tool("folio_list_fees", "Fees paid and fee refunds per month/quarter/year, calendar, security and account. Same as GET /fees.",
            objSchema(periodProps(), List.of("fileId"))));
        tools.add(tool("folio_list_taxes", "Taxes paid and tax refunds per month/quarter/year, calendar, security and account. Same as GET /taxes.",
            objSchema(periodProps(), List.of("fileId"))));
        tools.add(tool("folio_get_rebalancing", "Target against actual value of every category of one taxonomy, and per security and cash account the amount (and shares) to buy or sell to reach the target weights, as in PP's rebalancing view. Books nothing. Same as GET /taxonomies/{taxonomyId}/rebalancing.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID"), "taxonomyId", strProp("Taxonomy id"), "filter", strProp(FILTER_DOC), "asOf", strProp("ISO date"), "currency", strProp("ISO currency"),
                "amountToInvest", strProp(QueryParams.AMOUNT_TO_INVEST.description()),
                "includeNotHeld", boolProp(QueryParams.INCLUDE_NOT_HELD.description())), "prices", pricesProp()), List.of("fileId", "taxonomyId"))));
        tools.add(tool("folio_export_taxonomies", "Taxonomies with their categories and assignments in the JSON format of PP desktop: one object, or a list of all without taxonomyId. Import one with the operation taxonomy.import. Same as GET /export/taxonomies.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "taxonomyId", strProp("Taxonomy id")), List.of("fileId"))));
        tools.add(tool("folio_get_taxonomy_history", "Value of each category of one taxonomy over time. Same as GET /taxonomies/{taxonomyId}/history.",
            objSchema(withProps(periodProps(), "prices", pricesProp(), "taxonomyId", strProp("Taxonomy id")), List.of("fileId", "taxonomyId"))));
        tools.add(tool("folio_create_file", "Create a new, empty portfolio file in the data folder and return its file id. Then build it with folio_apply_changes (accounts, depots, securities, transactions).",
            objSchema(Map.of("name", strProp("File name without extension, e.g. 'Family'"),
                "baseCurrency", strProp("ISO 4217 base currency (default EUR)"),
                "format", strProp("portfolio (PP binary, default) or xml"),
                "source", strProp("Audit source label (default mcp)")), List.of("name"))));
        tools.add(tool("folio_list_watchlists", "List watchlists (addressed by name) with their securities.",
            objSchema(withProps(Map.of("fileId", strProp("Portfolio file ID")), "prices", pricesProp()), List.of("fileId"))));
        tools.add(tool("folio_list_reporting_periods", "List the file's custom reporting periods (shared with PP desktop) with their from/to as of today; pass from/to to period-based tools.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_list_client_filters", "List the file's grouped accounts (shared with PP desktop): named combinations of depots and cash accounts with an ownership share in percent. Pass a group's uuid as filter to any report.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_list_plans", "List savings plans (addressed by name) with interval, amount, last and next execution. With overview=true also amount per month, amount booked so far and status (UPCOMING, DUE, DORMANT) per plan, and the monthly totals per type without dormant plans.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"),
                "overview", boolProp("Monthly amounts, totals and status (default false)"),
                "filter", strProp("With overview: " + FILTER_DOC),
                "currency", strProp("With overview: ISO reporting currency")), List.of("fileId"))));
        tools.add(tool("folio_list_attributes", "List custom attribute types (id, target, kind) and the values set on securities, cash accounts, depots and savings plans.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_search_securities", "Search every online source of Portfolio Performance at once by ISIN, WKN, ticker, or name, best match first. One hit per security: ticker/currency are its primary market, markets lists every listing, currency is null when no source states it; totalCount says how many hits exist beyond limit. To add a hit to a file, pass its key to folio_get_search_hit.",
            objSchema(Map.of("query", strProp("Search query (ISIN, ticker, or name)"),
                "limit", intProp("Max hits (default 50, max 1000)")), List.of("query"))));
        tools.add(tool("folio_get_search_hit", "Everything the sources know about one hit of folio_search_securities, for a file: whether the file already has it (securityUuid), and its listings, the best one for the file first, each with its quote offers (state READY, or NEEDS_LOGIN / NEEDS_KEY). What a source in state FAILED or PAUSED knows is missing; ask again in a moment. Create the security with folio_apply_changes, operation instrument.createFromSearch, and the id of the chosen offer. For a new quote source of a security of the file pass 's~' + its uuid as key and the offer to instrument.setQuoteSource.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "key", strProp("key of the search hit, e.g. DE000BAY0017")),
                List.of("fileId", "key"))));
        tools.add(tool("folio_preview_quotes", "Closing prices of the last three months for an offer of folio_get_search_hit, and the currency they are in. Saves nothing. Use it to check an offer, and to learn the currency when the listing states none.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "offer", strProp("id of the offer")), List.of("fileId", "offer"))));
        tools.add(tool("folio_list_backups", "List Pre-Write Snapshot Backups for a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_get_audit_log", "Get append-only audit log entries for a file, newest first (paged with limit/offset).",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "limit", intProp("Max entries (default 50, max 500)"),
                "offset", intProp("Entries to skip, newest first (default 0); totalCount says how many exist")), List.of("fileId"))));
        tools.add(tool("folio_get_accounting_rules", "Read active accounting guidelines markdown for a file.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        tools.add(tool("folio_save_accounting_rules", "Atomically save custom accounting rules markdown (file or global scope) with audit log entry. Pass expectedVersion (the version from folio_get_accounting_rules) to fail with rules-changed instead of overwriting a concurrent edit.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "content", strProp("Markdown content"), "scope", strProp("file (default) or global"),
                "expectedVersion", strProp("Optional: version the edit is based on; omitted = last write wins"),
                "source", strProp("Optional: audit actor label shown in the activity log (default 'mcp')")), List.of("fileId", "content"))));
        tools.add(tool("folio_create_instrument", "Create a new security/instrument (with ISIN duplicate check and optional quote fetch).",
            opToolSchema("instrument.create", false)));
        tools.add(tool("folio_update_instrument", "Update metadata, quote feed or retired flag of an existing security. Omitted fields stay unchanged.",
            opToolSchema("instrument.update", false)));
        tools.add(tool("folio_assign_taxonomies", "Assign or replace taxonomy classifications for an instrument (supports dryRun=true, weight default 10000 = 100%).",
            opToolSchema("instrument.classify", true)));
        tools.add(tool("folio_create_transactions", "Validate (dryRun=true) or atomically commit a batch of transactions with portable [ref:externalId] idempotency.",
            opToolSchema("transactions.create", true)));
        tools.add(tool("folio_delete_transaction", "Delete a transaction and its coupled CrossEntry cleanly with Pre-Write Snapshot.",
            opToolSchema("transaction.delete", false)));
        tools.add(tool("folio_reconcile_portfolio", "Compare broker-reported holdings and cash balances against Folio.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "portfolioUuid", strProp("Optional depot UUID"), "holdings", Map.of("type", "array"), "cashBalances", Map.of("type", "array")), List.of("fileId"))));
        tools.add(tool("folio_test_quote_feed", "Try a quote feed configuration (feed, feedUrl, ticker, ...) for a new or "
                + "existing security without saving anything. Returns how many prices it found, the date range, the last "
                + "5 prices and errors. Use it before instrument.update / instrument.create changes a feed.",
            readToolSchema(InstrumentOps.FeedTestInput.class)));
        tools.add(tool("folio_describe_operations",
            "List every write operation folio_apply_changes accepts, with its description and JSON input schema. "
                + "Pass 'op' to get a single operation.",
            objSchema(Map.of("op", strProp("Operation name, e.g. account.create (optional)")), List.of())));
        tools.add(tool("folio_apply_changes", applyChangesDescription(), applyChangesSchema()));
        tools.add(tool("folio_refresh_quotes", "Refresh End-of-Day quotes via configured PP QuoteFeeds. A refresh that saves new prices creates a pre-write snapshot and an activity entry.",
            objSchema(Map.of("fileId", strProp("Portfolio file ID")), List.of("fileId"))));
        if (live != null) {
            tools.add(tool("folio_get_live_quotes", "Value and change of the last trading day with live quotes: total value, day change, quotes with their time, and why a security has no live quote. The first call starts loading and answers status=refreshing; call again after nextPollSeconds. Quotes stay in memory, the file is not changed. Same as GET /live.",
                objSchema(Map.of("fileId", strProp("Portfolio file ID"), "filter", strProp(FILTER_DOC), "currency", strProp("ISO reporting currency"),
                    "securities", strProp("Comma-separated security UUIDs to load quotes for besides the held ones")), List.of("fileId"))));
        }
        if (notices != null) {
            tools.add(tool("folio_list_notices", "List open problems that stay until fixed: securities whose quote source has no API key or Portfolio Performance login in Folio, an expired PP login, and quote feeds that failed in the last refresh. Credentials are entered by the user in Folio (Quote sources), never via MCP.",
                objSchema(Map.of(), List.of())));
        }
        tools.add(tool("folio_restore_backup", "Restore a Pre-Write Snapshot Backup atomically (creates a pre-restore safety snapshot first).",
            objSchema(Map.of("fileId", strProp("Portfolio file ID"), "backupId", strProp("Backup filename ID")), List.of("fileId", "backupId"))));
        return tools;
    }

    private Object describeOperations(String opName) {
        List<OperationInfo> all = writeService.executor().describe();
        if (opName == null) {
            return new OperationsResponse(all);
        }
        return all.stream().filter(o -> o.name().equals(opName.trim())).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Unknown operation: " + opName));
    }

    private List<String> operationNames() {
        return writeService.executor().catalog().all().stream().map(Operation::name).toList();
    }

    private String applyChangesDescription() {
        return "Apply one or more write operations to a file atomically: all succeed or nothing is written, with "
            + "ONE pre-write backup and ONE audit entry. Run with dryRun=true first: it validates and previews on a "
            + "copy. A change may set ref='$name'; later changes can use '$name' wherever a UUID is expected "
            + "(e.g. create a cash account, then a depot whose referenceAccountUuid is '$name'). "
            + "Broker PDFs and CSV exports import via import.pdf / import.csv with the file bytes base64-encoded. "
            + "Get input schemas from folio_describe_operations. Operations: " + String.join(", ", operationNames()) + ".";
    }

    private Map<String, Object> applyChangesSchema() {
        Map<String, Object> change = new LinkedHashMap<>(JsonSchemas.of(ChangeRequest.class));
        @SuppressWarnings("unchecked")
        Map<String, Object> changeProps = new LinkedHashMap<>((Map<String, Object>) change.get("properties"));
        Map<String, Object> opProp = new LinkedHashMap<>(castMap(changeProps.get("op")));
        opProp.put("enum", operationNames());
        changeProps.put("op", opProp);
        change.put("properties", changeProps);

        Map<String, Object> schema = new LinkedHashMap<>(JsonSchemas.of(ChangesetRequest.class));
        Map<String, Object> props = new LinkedHashMap<>();
        props.put("fileId", strProp("Portfolio file ID"));
        props.putAll(castMap(schema.get("properties")));
        Map<String, Object> changes = new LinkedHashMap<>(castMap(props.get("changes")));
        changes.put("items", change);
        props.put("changes", changes);
        schema.put("properties", props);
        schema.put("required", List.of("fileId", "changes"));
        return schema;
    }

    /**
     * Input schema of a resource-style write tool: {@code fileId} (+ {@code dryRun}) plus the fields of the
     * operation's input record, generated so the tool can never drift from what the server deserializes.
     */
    private Map<String, Object> opToolSchema(String opName, boolean withDryRun) {
        Map<String, Object> opSchema = JsonSchemas.of(writeService.executor().catalog().get(opName).inputType());
        Map<String, Object> props = new LinkedHashMap<>();
        props.put("fileId", strProp("Portfolio file ID"));
        if (withDryRun) props.put("dryRun", boolProp("Validate and preview without writing"));
        props.putAll(castMap(opSchema.get("properties")));
        props.put("source", strProp("Caller label for the audit log (default 'mcp')"));
        List<String> required = new ArrayList<>(List.of("fileId"));
        @SuppressWarnings("unchecked")
        List<String> opRequired = (List<String>) opSchema.getOrDefault("required", List.of());
        required.addAll(opRequired);
        return objSchema(props, required);
    }

    /** Schema of a read tool whose arguments are {@code fileId} plus a record. */
    private static Map<String, Object> periodProps() {
        Map<String, Object> props = new java.util.LinkedHashMap<>();
        props.put("fileId", strProp("Portfolio file ID"));
        props.put("filter", strProp(FILTER_DOC));
        props.put("from", strProp(QueryParams.PERIOD_FROM_DOC));
        props.put("to", strProp("ISO end date"));
        props.put("currency", strProp("ISO reporting currency"));
        return props;
    }

    private static Map<String, Object> pricesProp() {
        return enumProp("live: also use the quotes folio_get_live_quotes has loaded (default stored)", QueryParams.PRICES_VALUES);
    }

    private static Map<String, Object> withProp(Map<String, Object> props, String name, Object schema) {
        return withProps(props, name, schema);
    }

    /** {@code props} plus name/schema pairs, in order. */
    private static Map<String, Object> withProps(Map<String, Object> props, Object... nameSchemaPairs) {
        Map<String, Object> out = new LinkedHashMap<>(props);
        for (int i = 0; i < nameSchemaPairs.length; i += 2) {
            out.put((String) nameSchemaPairs[i], nameSchemaPairs[i + 1]);
        }
        return out;
    }

    private static Map<String, Object> readToolSchema(Class<?> record) {
        Map<String, Object> schema = JsonSchemas.of(record);
        Map<String, Object> props = new LinkedHashMap<>();
        props.put("fileId", strProp("Portfolio file ID"));
        props.putAll(castMap(schema.get("properties")));
        List<String> required = new ArrayList<>(List.of("fileId"));
        @SuppressWarnings("unchecked")
        List<String> recRequired = (List<String>) schema.getOrDefault("required", List.of());
        required.addAll(recRequired);
        return objSchema(props, required);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Object o) {
        return (Map<String, Object>) o;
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
    private static Map<String, Object> enumProp(String desc, Set<String> values) {
        return Map.of("type", "string", "description", desc, "enum", values.stream().sorted().toList());
    }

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

    /** A required text argument as sent (not trimmed; empty is left to the operation's own check). */
    private static String reqText(JsonNode args, String field) {
        if (args == null || !args.has(field) || args.get(field).isNull()) {
            throw new IllegalArgumentException("Missing required argument '" + field + "'");
        }
        return args.get(field).asText();
    }

    private static String optStr(JsonNode args, String field) {
        return optStr(args, field, null);
    }

    private static String optStr(JsonNode args, String field, String fallback) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return fallback;
        String s = args.get(field).asText();
        return s.isBlank() ? fallback : s.trim();
    }

    /**
     * An argument as the text a query string would carry, for the shared {@link QueryParams} checks:
     * strings and numbers as written, anything else (arrays, objects, booleans) as JSON so it fails
     * those checks instead of silently turning into a default.
     */
    private static String argText(JsonNode args, String field) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return null;
        JsonNode node = args.get(field);
        return node.isTextual() || node.isNumber() ? node.asText() : node.toString();
    }

    private CalculationService reports(JsonNode args) {
        return calculations.with(QueryParams.prices(argText(args, "prices")));
    }

    private static LocalDate optDate(JsonNode args, String field) {
        return QueryParams.optionalDate(field, argText(args, field));
    }

    private static QueryParams.Range optRange(JsonNode args) {
        return QueryParams.range(argText(args, "from"), argText(args, "to"));
    }

    private static String optCurrency(JsonNode args) {
        return QueryParams.optionalCurrency(argText(args, "currency"));
    }

    private static boolean optBool(JsonNode args, String field, boolean fallback) {
        if (args == null || !args.has(field) || args.get(field).isNull()) return fallback;
        return args.get(field).asBoolean(fallback);
    }

    private static int optInt(JsonNode args, String field, int fallback, int min, int max) {
        return QueryParams.optionalInt(field, argText(args, field), fallback, min, max);
    }

    /** Transaction types as a comma-separated string or a JSON array of strings. */
    private static Set<String> optTypes(JsonNode args, String field) {
        return QueryParams.types(joined(args, field));
    }

    /** A list argument, given as an array or as comma-separated text. */
    private static String joined(JsonNode args, String field) {
        JsonNode node = args != null ? args.get(field) : null;
        if (node != null && node.isArray()) {
            List<String> parts = new ArrayList<>();
            node.forEach(n -> parts.add(n.asText()));
            return String.join(",", parts);
        }
        return argText(args, field);
    }

    private static final class UnknownToolException extends RuntimeException {
        UnknownToolException(String msg) { super(msg); }
    }

    private static final class MethodNotFoundException extends RuntimeException {
        MethodNotFoundException(String msg) { super(msg); }
    }
}
