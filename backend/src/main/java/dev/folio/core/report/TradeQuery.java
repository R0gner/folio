package dev.folio.core.report;

/**
 * What the trades list shows. Every field may be null for its default.
 *
 * @param status  all, open or closed
 * @param result  all, profit or loss (a break-even trade is neither)
 * @param search  text in the name or ticker of the security or the name of the depot
 * @param lots    combined, or separate: every purchase is a trade of its own (PP's TradeGrouping)
 * @param groupBy {@value #BY_SECURITY} or the id of a taxonomy
 */
public record TradeQuery(String status, String result, String search, String securityUuid, String lots,
                         String groupBy, String sortBy, String sortDir) {

    public static final String BY_SECURITY = "security";

    public TradeQuery(String status, String securityUuid, String sortBy, String sortDir) {
        this(status, null, null, securityUuid, null, null, sortBy, sortDir);
    }
}
