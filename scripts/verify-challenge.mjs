import { certification } from '../shared/challenge.mjs';
const results = [];
for (let size = 3; size <= 100; size++) {
  const proof = certification(size);
  if (!proof.verified) throw new Error(`Prize eligibility blocked: ${size}×${size} failed verification.`);
  results.push({ size, ...proof });
}
console.log(`Challenge: all ${results.length} sizes certified for both move orders. 3×3: ${results[0].states} reachable positions; 4×4: ${results[1].states}; 5×5–100×100: every full-length winning line covered by disjoint pairs.`);
