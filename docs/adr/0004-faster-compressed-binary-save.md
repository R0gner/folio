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
   the file through `core/PpBinaryZipWriter`: PP's own uncompressed binary serialization
   (`ClientFactory.exportAs(..., BINARY)`, which leaves the client's save flags alone) in one ZIP entry
   `data.portfolio` deflated at level 4. Content and layout stay PP's; only the deflate level differs.
2. XML, encrypted and every other format still go through `ClientFactory` unchanged.
3. `Client.getSaveFlags()` is package-private in PP core and read by reflection. If that ever fails after a PP
   core update, Folio logs a warning and falls back to `ClientFactory.save` (slow, never wrong).
4. The writer only fills the temp file `PersistenceService` hands it; the save protocol (guard, fsync, hash,
   atomic move) is unchanged.

## Consequences

A write on such a file takes ~0.2 s instead of ~1.0 s, and the file is slightly smaller. Should PP core lower
its own level, Folio can go back to `ClientFactory.save` and delete the writer.
