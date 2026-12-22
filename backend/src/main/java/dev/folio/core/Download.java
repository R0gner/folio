package dev.folio.core;

/** Network requests an operation needs. They are planned under the file's lock, on copies, and sent without it. */
public interface Download {

    /** Sends the requests and returns when every one is answered. */
    void send();
}
