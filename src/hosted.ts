/** True on the published site; false in development and in the one-file copy people download. */
export const HOSTED = import.meta.env.PROD && import.meta.env.MODE !== 'single'
