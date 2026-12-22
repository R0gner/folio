package dev.folio.core.live;

import java.time.Duration;
import java.util.concurrent.Callable;

/**
 * One question to a quote feed. {@code call} works on its own copy of the security, so it may run on any thread.
 *
 * @param key    equal for requests with the same answer, whatever file they come from
 * @param source PP's grouping criterion: requests to one source are sent one after the other
 * @param pace   the shortest time between two of these requests the source is good for
 */
public record FeedRequest<T>(String key, String source, Duration pace, Callable<T> call) {}
