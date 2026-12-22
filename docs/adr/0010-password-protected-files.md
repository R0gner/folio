# ADR 0010: Password protected files are locked until somebody enters the password

Status: accepted

## Context

PP encrypts a file with a key derived from a password. Folio could open such a file only with a password from
`FOLIO_FILE_PASSWORDS`; without one the file was missing everywhere, with a line in the log. PP core offers what is
needed: it recognises an encrypted file, says when a password is wrong, and saves with a password.

## Decision

1. **A locked file is listed apart.** `GET /files` has `locked` (id and name) beside `files`. A file summary always
   has numbers, so nobody has to handle a file without any. Every other call for a locked file answers
   `423 file-locked`, except what needs no look inside: downloading it as it is, deleting it, listing its backups.
2. **Open for all, in memory only.** `POST /files/{id}/unlock` opens the file on the server, for every browser and
   agent, until Folio restarts. Folio needs the password to save, so it stays in the memory of the process. It is
   never written, logged or repeated in an answer. After a restart the file is locked again; who does not want that
   uses `FOLIO_FILE_PASSWORDS`.
3. **Saving keeps password and key length.** AES-256 stays AES-256.
4. **The password belongs to the file on disk.** Set, changed or removed outside Folio, it applies at once: the loaded
   state goes and the file is opened like a new one. Saving on with the old password would undo that change.
5. **Five tries.** After five wrong passwords in a row for a file, each further try costs a minute, for everybody.
6. **Opening writes nothing,** so it works in read-only mode.
7. **No tool for agents.** A password has no place in a chat. `folio_list_files` shows locked files, and the error
   says that the user has to open them in the web UI.

## Consequences

- After a restart a locked file gets no prices and no planned bookings until somebody opens it. An alert says so.
- Setting, changing or removing a password stays with PP desktop. So does closing a file again without a restart.
- The web UI never replaces a locked file by another one unasked: whoever used it last is asked for its password.
- The password travels like everything else: use HTTPS outside the own network.
