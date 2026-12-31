/** The saved design that the designer has open, by its address. The server takes no other value. */
export function openDesignId(tool: string): string | undefined {
  const id = tool === 'designer' ? new URLSearchParams(window.location.search).get('id') : null;
  return id !== null && /^[\w-]{1,64}$/.test(id) ? id : undefined;
}
