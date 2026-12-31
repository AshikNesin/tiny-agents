# File storage

The owner browses files on `/storage`: creates folders, uploads several files at once into the open folder, downloads a file byte for byte, views it in a new tab, renames it, deletes single files or a selection after confirming, and deletes a whole folder after confirming.

## Sub-features

- `storage-folder` creates a folder from `New folder`; opening it updates the breadcrumb and the `?path=` URL.
- `storage-upload` uploads many files in one go from `Upload` (toast `2 uploaded`); rows show name, size and date.
- `storage-download` downloads through the row's `Download <name>` button with the exact uploaded bytes.
- `storage-view` opens the file in a new tab when its name is clicked (button `View <name>`).
- `storage-rename` renames through the `Rename file` dialog.
- `storage-delete` deletes one file from its row after confirming (alertdialog `Delete "<name>"?`) or the selected files (`Select all files` / row checkboxes → `Delete` → `Delete "<name>"?` for one, `Delete N files?` for more).
- `storage-folder-delete` deletes a folder and its contents after `Delete folder "<name>/"?`.
- `storage-persist` keeps folder, files and names across a reload.

## How to get to it (user POV)

- Only by URL: `/storage` is not in the sidebar, the account menu or the ⌘K palette.
- `/storage?path=<folder>/` opens a folder directly; the home icon (`Go to root folder`) goes back to the root.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. Uploads land in the run's own `UPLOADS_DIR`. No folder `verify-folder-<stamp>`.

- **Folder.** `New folder` → dialog `New folder`, `Name` = `verify-folder-<stamp>`, `Create folder`. Cell with the name. Click its button: URL has `path=verify-folder-<stamp>`, breadcrumb navigation contains it.
- **Upload.** Click `Upload` and answer the file chooser with `hello-<stamp>.txt` (UTF-8 text with `✓`) and `bytes-<stamp>.bin` (512 bytes, every byte value). Text `2 uploaded`; both rows; the binary row reads `512 Bytes`.
- **Download.** `Download bytes-<stamp>.bin` → a browser download named the same whose bytes equal the upload. Second view: `GET /api/v1/storage/files/download?filePath=…` returns the same bytes.
- **View.** The file name (button `View hello-<stamp>.txt`) → a new tab whose body shows the file's text (expected `second line ✓`).
- **Rename.** `Rename hello-<stamp>.txt` → dialog `Rename file`, `New name` prefilled; set `renamed-<stamp>.txt`, `Rename`. New row, old row gone; `GET /storage/files?folder=…` agrees. Reload: rows still there.
- **Delete.** `Delete renamed-<stamp>.txt` → alertdialog `Delete "renamed-<stamp>.txt"?` → `Delete` removes it. `Select all files` shows `Clear (2)` (the folder's `.keep` marker counts); `Clear (2)` resets. Tick the binary row's checkbox → `Clear (1)` → `Delete` → alertdialog `Delete "bytes-<stamp>.bin"?` → `Delete`.
- **Folder delete.** `Go to root folder`, `Delete folder verify-folder-<stamp>` → alertdialog `Delete folder "verify-folder-<stamp>/"?` → `Delete`. Cell gone; the root listing no longer has it.
- **Proof.** `ta-verify drive $S/journeys/storage.mjs` → `storage/uploaded`, `storage/renamed-after-reload`, `storage/folder-deleted`, `storage/view-tab.png`.

## Gotchas

- Regression check for #168 (fixed 2026-11): `View` opens a blob URL, and a blob keeps only `text/plain`, so UTF-8 text decoded as windows-1252 (`✓` as `âœ“`). The download route now adds `charset=utf-8` and `View` re-types text blobs; the step `View decodes UTF-8 text correctly` asserts the right text. The breadcrumb's console check (#172) is in `result.json` `consoleErrors`.
- A folder is a `.keep` marker: it is listed as a file inside the folder, `Select all files` selects it, and deleting it removes the (now empty) folder.
- Upload through the `Upload` button's file chooser (`page.waitForEvent("filechooser")`), not the hidden input: the FeedbackBee embed adds another file input to the page.
- Storage is per instance, not per user; stamp every name.
- The breadcrumb is `Breadcrumbs` from `@groot/ui/breadcrumb`: the root crumb is the button `Go to root folder`, each parent folder is a button named after the folder, and the current folder is plain text.
