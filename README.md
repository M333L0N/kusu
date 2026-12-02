# Kusu · Sudoku

Sudoku clásico para el navegador, en español. Sin cuentas, backend ni servicios externos.

```bash
npm install
npm run dev        # desarrollo en http://localhost:5173
npm run build      # compilación de producción en dist/
npm run preview    # sirve dist/ en http://localhost:4173
```

## Controles

| Acción | Teclado | Mouse / táctil |
| --- | --- | --- |
| Seleccionar | Flechas | Clic en la casilla |
| Escribir | 1–9 (fila superior o teclado numérico) | Botonera 1–9 |
| Nota rápida | Mayús + 1–9 | Botón Notas + botonera |
| Modo notas | N | Botón Notas |
| Borrar | Supr, Retroceso o 0 | Botón Borrar |
| Deshacer | Ctrl+Z (o U) | Botón Deshacer |
| Pista | P (otra vez: ver la jugada) · Esc cierra | Botón Pista |

## Niveles

Cada tablero se clasifica en el **primer nivel cuyo conjunto de técnicas lo resuelve**
(`src/sudoku/logic.ts`, `TECHNIQUE_LEVEL`). El resolutor siempre busca primero la
deducción más sencilla y vuelve a empezar por ella después de cada avance.

| Nivel | Técnicas que añade |
| --- | --- |
| Fácil | Último número de una región (fila, columna o bloque) · único lugar de un dígito en un bloque |
| Medio | Único lugar en una fila o columna · único candidato. Solo colocaciones directas, sin eliminar candidatos |
| Difícil | Candidatos bloqueados (apuntando y reclamando) · par desnudo |
| Avanzado | Par oculto · trío desnudo · trío oculto |
| Experto | X-Wing · Swordfish · XY-Wing · XYZ-Wing · cuartetos desnudos y ocultos |

**Cuartetos.** Un cuarteto en una unidad con 7 casillas libres o menos equivale a un par o
trío complementario, que el resolutor encuentra antes. Solo aporta algo en unidades con
8–9 casillas libres, donde es tan difícil de ver como un pez, así que está en Experto.
Ningún tablero del banco actual lo necesita.

### Métricas de esfuerzo

Para calificar, el resolutor avanza por **rondas**. En cada ronda aplica a la vez todas las
instancias de la técnica más sencilla disponible. Así el recorrido no depende del orden en
que se recorren filas y columnas, y las métricas son **idénticas** para cualquier
transformación del tablero, que es lo que hace el juego al servir una partida. `npm run verify`
lo comprueba.

- **Rondas de eliminación**: cuántas veces hubo que recurrir a técnicas de nivel Difícil o superior.
- **Racha máxima**: mayor número de rondas de eliminación seguidas antes de poder colocar un número.
- **Rondas de Medio**: cuántas veces solo servía una técnica de Medio (las de Fácil no alcanzaban).
- **Opciones medias**: cuántas casillas se podían colocar a la vez, de media (holgura).

### Umbrales (`src/sudoku/levels.ts`)

Se fijaron después de ver la distribución real de ~8 500 candidatos (`npm run bank` la
imprime). Cortan los casos atípicos, en torno al decil superior.

| Nivel | Pistas | Condiciones | Distribución de candidatos |
| --- | --- | --- | --- |
| Fácil | 30–38 | ≥ 3,5 opciones medias | opciones p50 3,4 (con menos pistas baja la holgura) |
| Medio | 24–34 | 2–8 rondas de Medio · 0 eliminaciones | rondas de Medio p10 1 · p50 2 · máx 9 |
| Difícil | 24–32 | ≤ 3 rondas de eliminación · racha ≤ 2 · ≥ 2 rondas de Medio | eliminación p50 1 · p90 3; racha p90 2 |
| Avanzado | 24–34 | ≤ 6 rondas de eliminación · racha ≤ 5 | eliminación p90 5 · máx 8; racha máx 8 |
| Experto | 24–34 | ≤ 8 rondas de eliminación · racha ≤ 6 | eliminación p90 6 · máx 11; racha máx 9 |

Dentro de cada nivel, los 60 tableros se eligen por muestreo del punto más lejano: número de
pistas, eliminaciones, racha, holgura y técnica más difícil. El resultado da variedad; por
ejemplo, en Experto hay 10 X-Wing, 29 XY-Wing, 12 XYZ-Wing y 9 Swordfish.

## Banco de tableros

`src/data/bank.json`: 60 tableros por nivel. Cada uno tiene solución única, verificada por
búsqueda exhaustiva, y una ruta lógica completa sin adivinar con las técnicas de su nivel.

```bash
npm run bank     # regenera el banco (reproducible: semilla fija); imprime la distribución
npm run verify   # unicidad, solución, nivel, umbrales e invariancia ante transformaciones
npm run audit    # reparto por nivel de cualquier banco: npm run audit -- scripts/data/bank-v1.json
npm test         # lógica del juego, niveles, pistas y compatibilidad de partidas guardadas
```

`scripts/build-bank.ts` reutiliza los tableros del banco original
(`scripts/data/bank-v1.json`) que encajan en algún nivel. Completa el resto así:

- **Fácil y Medio**: quita pistas mientras el tablero siga resoluble con las técnicas del nivel.
- **Difícil y Experto**: tableros mínimos sin restricción.
- **Avanzado**: es raro (en la exploración salió 1 de cada 150 tableros mínimos). Se obtiene
  devolviendo una pareja de pistas a tableros de Experto o fuera del motor.

Cada partida aplica una transformación aleatoria (permutar dígitos, filas, columnas, bandas,
trasponer). Conserva la unicidad, el nivel y las métricas.

## Pistas

El botón «Pista» funciona en dos pasos:

1. **Orientar**: marca una zona y dice qué buscar.
2. **Explicar**: describe la deducción concreta, resalta en ocre las casillas que la
   justifican, las eliminaciones (borde discontinuo) y la casilla destino (borde continuo).
   La jugada la hace el jugador.

La pista se calcula con el mismo resolutor, a partir de los números escritos. Las notas
del jugador no se usan para deducir, porque pueden estar incompletas. Si la deducción
necesita eliminar candidatos, solo se explican las eliminaciones de las que depende la
colocación. Si hay un número incorrecto, la pista ofrece señalarlo antes de sugerir otra
jugada. La pista se invalida al cambiar cualquier número del tablero; las notas no la
invalidan.

## Partidas guardadas

La partida, las notas, el historial de Deshacer y la dificultad se guardan en
`localStorage` (`kusu:partida:v1`). Las partidas del formato anterior (versión 1, tres
niveles) se retoman intactas. Solo la etiqueta de dificultad se recalcula con la escala
nueva. `tests/fixtures/partida-v1.json` es una partida real del formato anterior y se
prueba en `npm test`.
