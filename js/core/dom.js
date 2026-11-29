/** Tiny DOM helpers shared by the shell and the games. */

/** Escapes text for safe interpolation into an HTML template string. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Leave native keyboard controls and OS shortcuts to the browser. */
export function isGameShortcut(event) {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (target.closest('input, select, textarea, [contenteditable]')) return false;
  const activatesControl = event.key === 'Enter' || event.key === ' ' || event.code === 'Space';
  return !(activatesControl && target.closest('button, a[href], summary'));
}
