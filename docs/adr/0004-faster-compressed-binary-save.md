# ADR 0004: Folio zips PP's binary format itself at deflate level 4

Status: accepted

## Context

Every write saves the whole portfolio file. For a compressed binary `.portfolio` file (PP's default format),
`ClientFactory.save` serializes the client with PP's protobuf writer and wraps it in a ZIP entry deflated at
level 9. Profiling a save of a 1.5 MB file (3.1 MB uncompressed, ~240k prices) showed ~1.0 s per write, of
which ~0.9 s was the deflater alone; serialization took ~20 ms. Level 9 brings nothing on this data:

| Deflate level | Serialize + zip | File size |
|---|---|---|
| 0 (no compression) | 26 ms | 3.14 MB |
| 1 | 77 ms | 1.50 MB |
| 3 | 97 ms | 1.49 MB |
| 4 | 99 ms | 1.47 MB |
| 5 | 130 ms | 1.46 MB |
| 6 | 221 ms | 1.47 MB |
| 9 (PP core) | 893 ms | 1.47 MB |

PP reads a ZIP with any deflate level (or stored entries); it does not read other compression methods, and it
does not load back a bare uncompressed binary file. Compression still matters: every write keeps a pre-write
snapshot, and the tiered retention keeps 100+ of them.

## Decision

1. For a client whose PP save flags are exactly `BINARY` + `COMPRESSED`, `PortfolioClientAdapter.save` writes
   the file through `core/PpBinaryZipWriter`:
   - Serializes PP's own uncompressed binary protobuf directly into memory via `ProtobufWriter` (falling back
     to `ClientFactory.exportAs(..., BINARY)` if reflective access ever fails after a PP core update), avoiding
     the intermediate `.bin` file on disk.
   - Compresses payloads `>= 512 KB` across up to `min(availableProcessors, 8)` daemon worker threads in 256 KB
     blocks with a 32 KB rolling preset dictionary (`Deflater.SYNC_FLUSH` per non-final block, standard
     single-entry `data.portfolio` ZIP at deflate level 4, ±0.05 % of single-core size); smaller files and
     single-core hosts use single-core `ZipOutputStream` at level 4.
   - Streams bytes through a `DigestOutputStream` to return the output file's SHA-256 directly to
     `PersistenceService.saveAtomically`, avoiding a second full disk read pass before atomic rename while
     preserving the exact pre-rename `fsync` + hash + guard protocol.
2. For `MutationExecutor.loadWorkingCopy`, `PortfolioClientAdapter.tryLoadCompressedBinary` parses SHA-verified
   unencrypted compressed binary bytes directly in memory (`ZipInputStream` + `ProtobufWriter.load` +
   `SaveFlag.COMPRESSED`) without writing a temporary directory/file to disk; XML, encrypted, and other formats
   fall back in `MutationExecutor` to a temporary file passed to `ClientFactory.load`.
3. XML, encrypted, and every other save format still go through `ClientFactory` unchanged.
4. `Client.getSaveFlags()` and `ProtobufWriter` are package-private in PP core and accessed by reflection. If
   either ever fails after a PP core update, Folio logs a warning and falls back cleanly to `ClientFactory`
   (slower, never wrong).
5. The writer only fills the temp file `PersistenceService` hands it; every persistence invariant (optimistic
   guard, pre-write snapshot, `fsync`, pre-rename hash, atomic move, rollback/poisoning) stays unchanged.

## Consequences

On multi-core hosts, end-to-end write latency drops by ~44 % on medium portfolios (`1.2 MB`: ~179 ms → ~100 ms)
and ~52 % on large portfolios (`5.2 MB`: ~620 ms → ~300 ms, with deflate itself up to 6.5× faster) without
increasing steady-state container RAM or weakening any ADR 0001/0002 safety invariant. Every saved file stays
a standard RFC 1951 single-entry ZIP that unmodified Portfolio Performance Core loads back identically.
