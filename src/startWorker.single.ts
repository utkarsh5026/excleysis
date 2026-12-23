// Takes the place of startWorker.ts in the one-file copy (see vite.config.ts), where the worker's code has to travel inside the page.
import InlineWorker from './worker?worker&inline'

export const startWorker = () => new InlineWorker()
