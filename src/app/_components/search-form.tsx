import { buttonClass, fieldClass } from "./styles";

/** The site search: a plain GET form to /search, so it works without JavaScript. */
export function SearchForm({ defaultValue = "", prominent = false }: { defaultValue?: string; prominent?: boolean }) {
  return (
    <form role="search" action="/search" method="get" aria-label="Search Deals and Products" className="w-full">
      <label htmlFor="search-query" className={prominent ? "block text-lg font-semibold" : "block font-semibold"}>
        Search by product, brand, model or barcode
      </label>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <input
          id="search-query"
          name="q"
          type="search"
          defaultValue={defaultValue}
          maxLength={200}
          autoComplete="off"
          className={`${fieldClass} flex-1 ${prominent ? "text-lg" : ""}`}
        />
        <button type="submit" className={buttonClass}>
          Search
        </button>
      </div>
    </form>
  );
}
