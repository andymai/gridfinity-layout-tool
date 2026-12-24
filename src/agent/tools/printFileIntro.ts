import type { ToolContext } from '../contract/tool';

export function printFileIntro(
  what: string,
  context: Pick<ToolContext, 'printFilesOnDisk'>,
  made: string,
  item: string
): string {
  return context.printFilesOnDisk === true
    ? `The ${what} is on this computer. Give the person its path.`
    : `For the ${what}, give the person this download link. It works for 24 hours. The server makes ${made} on the first open, which can take some minutes for a large ${item}.`;
}
