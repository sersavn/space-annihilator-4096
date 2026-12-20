export const isProductSuite = id => id==="browser" || id==="visual";

export function splitRuns(runs) {
  const code={}, product={};
  for (const [id,result] of Object.entries(runs))
    (isProductSuite(id)?product:code)[id]=result;
  return {code,product};
}

// Older snapshots combined code and product metrics. Keep them in the archive.
export const codeHistory = archive => archive.filter(entry=>entry.scope==="code");
