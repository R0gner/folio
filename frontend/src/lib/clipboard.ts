/**
 * Copies a text; false when the browser refuses. Over plain http (a home network without a certificate) there is no
 * `navigator.clipboard`, only the older copy command.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    let copied = false;
    const fill = (event: ClipboardEvent) => {
      event.clipboardData?.setData('text/plain', text);
      event.preventDefault();
      event.stopImmediatePropagation();
      copied = true;
    };
    document.addEventListener('copy', fill, { capture: true });
    try {
      return document.execCommand('copy') && copied;
    } finally {
      document.removeEventListener('copy', fill, { capture: true });
    }
  }
}
