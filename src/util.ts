// Assertions for values TypeScript cannot prove non-null: index
// access under noUncheckedIndexedAccess, Map.get after a has() check,
// regex match groups. Throws loudly instead of asserting blindly.
export function must<T>(v: T | null | undefined, what = "value"): T {
	if (v === null || v === undefined) throw new Error(`scatterboard: missing ${what}`);
	return v;
}
