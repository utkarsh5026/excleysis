import { isCleanStep } from './clean'
import { FORMATS } from './convert'
import type { Recipe } from './recipe'

const KEY = 'excleysis.recipes.v1'

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
const isNumberOrNull = (x: unknown) => x === null || typeof x === 'number'

/** Saved data can be old or damaged, so anything that does not look like a recipe is skipped. */
function isRecipe(x: unknown): x is Recipe {
  return (
    isObject(x) &&
    typeof x.id === 'string' &&
    typeof x.name === 'string' &&
    typeof x.query === 'string' &&
    // Recipes saved before clean-up existed have none.
    (x.cleanup === undefined || (Array.isArray(x.cleanup) && x.cleanup.every(isCleanStep))) &&
    isNumberOrNull(x.limit) &&
    (x.sort === null || (isObject(x.sort) && typeof x.sort.column === 'string')) &&
    Array.isArray(x.fields) &&
    x.fields.every((f) => isObject(f) && typeof f.column === 'string' && (f.rename === null || typeof f.rename === 'string')) &&
    Array.isArray(x.filters) &&
    x.filters.every((f) => isObject(f) && typeof f.column === 'string' && (f.kind === 'values' ? Array.isArray(f.values) : f.kind === 'range' && isNumberOrNull(f.min) && isNumberOrNull(f.max))) &&
    ['keep', 'camel', 'snake'].includes(x.style as string) &&
    FORMATS.some((f) => f.id === x.format) &&
    isObject(x.options)
  )
}

export function loadRecipes(): Recipe[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter(isRecipe).map((r) => ({ ...r, cleanup: (r as Partial<Recipe>).cleanup ?? [] })) : []
  } catch {
    return []
  }
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const recipeNamed = (name: string) => loadRecipes().find((r) => sameName(r.name, name))

/** Reads the list again before writing, so a recipe saved in another tab is not lost. Throws if the browser refuses. */
export function saveRecipe(recipe: Recipe): void {
  localStorage.setItem(KEY, JSON.stringify([recipe, ...loadRecipes().filter((r) => !sameName(r.name, recipe.name))]))
}

export function deleteRecipe(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(loadRecipes().filter((r) => r.id !== id)))
}
