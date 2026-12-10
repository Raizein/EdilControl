import type { DemoDatabase, ID, Product, ProductCategoryNode } from "@/types/domain";
import { productCategorySchema, type ProductCategoryInput } from "@/lib/validation/schemas";
import { type Action, DomainError, addAudit, assertCan, guard, iso, ok } from "@/lib/domain/core";
import { parseInput } from "@/lib/domain/parse";

/**
 * Categorie degli articoli a due livelli (categoria › sottocategoria), come nell'anagrafica dell'ERP.
 * Stesse regole del server (0014): nome unico allo stesso livello senza distinguere maiuscole e minuscole,
 * conservato com'è scritto; al massimo due livelli.
 */

export const sameCategoryName = (a: string, b: string) => a.trim().toLocaleLowerCase("it-IT") === b.trim().toLocaleLowerCase("it-IT");

const byName = (a: ProductCategoryNode, b: ProductCategoryNode) => a.name.localeCompare(b.name, "it");

/** Categorie principali attive, in ordine alfabetico. */
export function mainCategories(db: Pick<DemoDatabase, "productCategories">): ProductCategoryNode[] {
  return db.productCategories.filter((c) => !c.parentId && c.active).sort(byName);
}

/** Sottocategorie attive di una categoria (nessuna se la categoria è vuota). */
export function subcategoriesOf(db: Pick<DemoDatabase, "productCategories">, categoryId: ID | null | undefined): ProductCategoryNode[] {
  if (!categoryId) return [];
  return db.productCategories.filter((c) => c.parentId === categoryId && c.active).sort(byName);
}

/** Nomi di categoria e sottocategoria di un articolo (stringa vuota se mancano). */
export function categoryLabels(
  db: Pick<DemoDatabase, "productCategories">,
  product: Pick<Product, "categoryId" | "subcategoryId">,
): { category: string; subcategory: string } {
  const find = (id: ID | null) => (id ? db.productCategories.find((c) => c.id === id)?.name ?? "" : "");
  return { category: find(product.categoryId), subcategory: find(product.subcategoryId) };
}

/** «COMPONENTI › VALVOLE», «COMPONENTI» oppure stringa vuota. */
export function categoryPath(db: Pick<DemoDatabase, "productCategories">, product: Pick<Product, "categoryId" | "subcategoryId">): string {
  const { category, subcategory } = categoryLabels(db, product);
  return [category, subcategory].filter(Boolean).join(" › ");
}

/** La categoria è principale e la sottocategoria (se c'è) appartiene proprio a quella categoria. */
export function assertClassification(db: Pick<DemoDatabase, "productCategories">, categoryId: ID | null, subcategoryId: ID | null): void {
  if (categoryId) {
    const c = db.productCategories.find((x) => x.id === categoryId);
    if (!c || c.parentId) throw new DomainError("Categoria non valida: scegline una dall'elenco.");
  }
  if (subcategoryId) {
    if (!categoryId) throw new DomainError("Scegli prima la categoria, poi la sottocategoria.");
    const s = db.productCategories.find((x) => x.id === subcategoryId);
    if (!s || s.parentId !== categoryId) throw new DomainError("La sottocategoria non appartiene alla categoria scelta.");
  }
}

/** Categoria con lo stesso nome allo stesso livello, se esiste. */
export function findCategory(db: Pick<DemoDatabase, "productCategories">, parentId: ID | null, name: string): ProductCategoryNode | undefined {
  return db.productCategories.find((c) => (c.parentId ?? null) === (parentId ?? null) && sameCategoryName(c.name, name));
}

/**
 * Crea una categoria (parentId vuoto) o una sottocategoria. Idempotente come `create_product_category`:
 * con lo stesso nome allo stesso livello restituisce la categoria esistente.
 */
export const createProductCategory: Action<ProductCategoryInput, ID> = (db, input, ctx) =>
  guard(() => {
    assertCan(ctx.user, "inventory.manage");
    const v = parseInput(productCategorySchema, input);
    const name = v.name.trim();
    if (v.parentId) {
      const parent = db.productCategories.find((c) => c.id === v.parentId);
      if (!parent) throw new DomainError("Categoria superiore non trovata.");
      if (parent.parentId) throw new DomainError("Al massimo due livelli: categoria › sottocategoria.");
    }
    const existing = findCategory(db, v.parentId, name);
    if (existing) return ok(db, existing.id, { duplicate: true });
    const node: ProductCategoryNode = { id: ctx.newId(), parentId: v.parentId, name, active: true, createdAt: iso(ctx.now) };
    let next: DemoDatabase = { ...db, productCategories: [...db.productCategories, node] };
    next = addAudit(next, ctx, {
      action: "categoria.creata",
      entityType: "product_category",
      entityId: node.id,
      summary: v.parentId ? `Creata la sottocategoria ${name}` : `Creata la categoria ${name}`,
    });
    return ok(next, node.id);
  });
