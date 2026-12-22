package dev.folio.core.ops;

import dev.folio.core.Download;
import java.util.Optional;
import java.util.function.Supplier;

/**
 * The download of one change. The preview plans it, the executor sends it while no lock is held and then previews and
 * commits again; the commit stores the answers.
 */
public final class DownloadSlot {

    private Download planned;
    private boolean sent;

    @SuppressWarnings("unchecked")
    <D extends Download> Optional<D> get(Supplier<D> plan) {
        if (planned == null) planned = plan.get();
        return sent ? Optional.of((D) planned) : Optional.empty();
    }

    public boolean waiting() {
        return planned != null && !sent;
    }

    public void send() {
        if (!waiting()) return;
        planned.send();
        sent = true;
    }
}
