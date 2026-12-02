// Transformaciones que preservan la validez, la unicidad y las técnicas necesarias:
// permutar dígitos, filas dentro de una banda, bandas, columnas dentro de una pila,
// pilas, y trasponer. Dan variedad sin salir del banco verificado.

type Rng = () => number;

function perm3(rng: Rng): number[] {
  const p = [0, 1, 2];
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

export interface Transform {
  digits: number[]; // digits[d] = nuevo dígito para d (índice 1..9)
  rowMap: number[]; // fila destino → fila origen
  colMap: number[];
  transpose: boolean;
}

export function randomTransform(rng: Rng = Math.random): Transform {
  const ds = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = 8; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ds[i], ds[j]] = [ds[j], ds[i]];
  }
  const axis = () => {
    const bands = perm3(rng);
    const map: number[] = [];
    for (const band of bands) for (const r of perm3(rng)) map.push(band * 3 + r);
    return map;
  };
  return { digits: [0, ...ds], rowMap: axis(), colMap: axis(), transpose: rng() < 0.5 };
}

export function applyTransform(grid: readonly number[], t: Transform): number[] {
  const out = new Array(81).fill(0);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const sr = t.rowMap[r];
      const sc = t.colMap[c];
      const src = t.transpose ? sc * 9 + sr : sr * 9 + sc;
      out[r * 9 + c] = t.digits[grid[src]] ?? 0;
    }
  }
  return out;
}
