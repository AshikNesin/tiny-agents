# No release: client tests wait for popups before reading them

Lint rule R29 (`repo/await-popups`) fails a client test that reads an option, menu, listbox or dialog with a synchronous `getBy*Role` outside `waitFor`. The 46 reads that did this now `await` `findBy*Role`. The change touches `scripts/`, `tests/client/` and `docs/reference/rules.md` only.
