/** Copy text: the clipboard API where allowed, else copy from a hidden box. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* sandboxed: fall back */
  }
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.append(box);
  box.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    /* blocked */
  }
  box.remove();
  return ok;
}
