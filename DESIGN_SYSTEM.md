# Design System: Panel de ventas

Aplica a la versión PHP (`public/`) y a la demo estática (`docs/`). Las dos usan **el mismo `styles.css`**, el mismo marcado base y las mismas clases. Si cambiás uno, copiá el cambio al otro.

## 1. Identidad visual

- **Personalidad:** herramienta de análisis sobria y confiable. Datos primero, sin decoración.
- **Sensación:** calma, precisión, claridad. Formalidad media. Densidad media (muchos números, mucho aire alrededor).
- **Superficies:** planas, con borde de 1 px y una sombra mínima. Sin gradientes. En modo oscuro no hay sombras.
- **Color:** un solo color de marca (verde azulado), neutros fríos (slate) y un acento ámbar usado solo en gráficos y como segunda serie.
- **Iconografía:** no se usan íconos. Todo se comunica con texto. Si se agregan, línea de 1.5 px, un solo set.
- **Modo oscuro:** automático con `prefers-color-scheme`. No hay botón de cambio.

## 2. Principios

1. La información manda; la interfaz no compite con ella.
2. Una acción principal por bloque (`Importar` es el único botón relleno).
3. El color nunca es la única señal: las leyendas de gráficos llevan porcentaje, los estados llevan texto y barra lateral.
4. Mismos componentes, mismos estados, en toda la app.
5. Sin dependencias: HTML, CSS y JS vanilla.

## 3. Design tokens

Todos viven en `:root` al inicio de `styles.css`. No usar valores sueltos (colores hex, px de espaciado) fuera de ahí.

### Color (modo claro / oscuro)

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--color-primary` | `#0f766e` | `#2dd4bf` | Acción principal, enlaces, KPI, barras |
| `--color-primary-hover` | `#115e59` | `#5eead4` | Hover del primario |
| `--color-primary-soft` | `#e6f4f2` | `#12332f` | Fondo de badge |
| `--color-on-primary` | `#ffffff` | `#04211e` | Texto sobre primario |
| `--color-secondary` | `#334155` | `#cbd5e1` | Texto de apoyo fuerte |
| `--color-accent` | `#b45309` | `#fbbf24` | Acento puntual |
| `--color-bg` | `#f5f7f8` | `#0b1317` | Fondo de página |
| `--color-surface` | `#ffffff` | `#121c22` | Tarjetas |
| `--color-surface-elevated` | `#ffffff` | `#17232a` | Elementos sobre tarjeta (vendedores) |
| `--color-surface-sunken` | `#eef2f4` | `#0e171c` | Pistas de barra, hover de fila, `code` |
| `--color-text` | `#0f172a` | `#e8eef2` | Texto principal |
| `--color-text-secondary` | `#526071` | `#9aa8b4` | Etiquetas, ayudas |
| `--color-border` / `-strong` | `#dde3e8` / `#b6c0ca` | `#243440` / `#3a4d5b` | Bordes de tarjeta / de control |
| `--color-success`, `-warning`, `-danger`, `-info` (+ `-soft`) | ver CSS | ver CSS | Resultados de importación, avisos |

Gráficos: `--chart-1` a `--chart-7`, `--chart-grid`, `--chart-axis`. Orden de uso: teal, ámbar, slate oscuro, teal claro, gris azulado, ámbar oscuro, teal pálido. Máximo 7 series.

Contraste: el texto sobre fondo cumple WCAG 2.2 AA (4.5:1) en ambos modos. Los colores de estado se usan como texto sobre su `-soft`.

### Tipografía

- Familia: `--font-sans` (fuente del sistema, sin descargas). Una sola familia.
- Escala: `--text-xs` 12, `--text-sm` 13, `--text-base` 15, `--text-lg` 17, `--text-xl` 22, `--text-2xl` 26 (px).
- Pesos: 400, 500, 600, 700. Interlineado: `--leading-tight` 1.25 (títulos, cifras), `--leading-normal` 1.5.
- Títulos: `h1` 22/700; `h2` 17/600. Etiquetas de tabla: 12, mayúsculas, `--tracking-caps` 0.05em.
- Cifras: `font-variant-numeric: tabular-nums` en KPI, tablas, barras y vendedores. Formato es-AR (`1.234,50`).

### Espaciado, bordes, sombras

- Espaciado base 4 px: `--space-1` 4, 2 → 8, 3 → 12, 4 → 16, 5 → 20, 6 → 24, 8 → 32, 10 → 40.
- Radios: `--radius-sm` 6 (code), `--radius` 8 (controles), `--radius-lg` 12 (tarjetas), `--radius-pill` (badge, barras).
- Borde: `--border` (1 px). Sombras: `--shadow-sm` (tarjetas), `--shadow-md` (toast).

### Layout y controles

- `--max-width` 1120 px. Alto de controles: `--control-h` 40 px; `--control-h-sm` 32 px; en móvil todos pasan a `--touch-min` 44 px.
- Z-index: `--z-toast` 50 (única capa flotante).
- Movimiento: `--duration-fast` 120 ms, `--duration` 200 ms, `--ease`. Con `prefers-reduced-motion` se reducen a casi cero.
- Foco: `--focus-ring` (anillo de 2 px de `--color-primary` con separación).

### Breakpoints

| Nombre | Ancho | Cambio |
|---|---|---|
| md | ≤ 860 px | Grillas de 2 columnas pasan a 1; menos padding |
| sm | ≤ 640 px | Controles de 44 px; filtros en 2 columnas; exportar en columna; gráfico mensual con scroll interno; tabla como lista de tarjetas |

El CSS no permite `var()` en media queries, por eso los valores se repiten ahí. Si cambian, actualizar tokens y consultas juntos.

## 4. Componentes

| Componente | Clase / elemento | Notas |
|---|---|---|
| Encabezado | `.topbar` > `.topbar-inner` | Título, badge `demo` (solo en la demo), descripción |
| Tarjeta | `.card` | Todo bloque de contenido. Título `h2` |
| KPI | `.kpis` > `.kpi` (`.label`, `.value`) | Borde superior de 3 px en color primario |
| Botón | `.btn`, `.btn.primary`, `.btn.small`, `.btn.danger` | Un solo `primary` por bloque |
| Selector de archivo | `.file-pick` | Input nativo oculto accesiblemente + `label.btn` + `#file-name`. Textos en español |
| Campos | `input`, `select`, `label` | La etiqueta envuelve al control |
| Filtros | `.filters` | Fila que se adapta; botón Limpiar |
| Exportar | `.exports` > `.export-group` | Grupos Detalle y Resumen, cada uno con CSV y Excel |
| Ayuda plegable | `details.hint` | Formato aceptado de archivos |
| Resultado | `.result.ok / .warn / .err` | Fondo suave, texto del estado y barra lateral |
| Toast | `.toast`, `.toast.err` | `role="status"` |
| Barras horizontales | `.hbar` | Nombre, valor y pista |
| Vendedor | `.sellers` > `.seller` | |
| Gráfico de barras / dona | SVG con `.chart-bar`, `.chart-grid`, `.chart-axis`; dona con `stroke: var(--chart-n)` | `role="img"` y `aria-label` |
| Tabla | `table` con `td[data-label]` | En ≤ 640 px cada fila es una tarjeta con su etiqueta |
| Paginador | `.pager` | |

## 5. Estados

| Estado | Regla |
|---|---|
| Hover | Fondo `--color-surface-sunken` (botones secundarios), `--color-primary-hover` (primario), fila de tabla resaltada |
| Focus | `:focus-visible` con `--focus-ring`. Nunca se quita sin reemplazo |
| Active | Fondo `--color-border` en botones secundarios |
| Disabled | Opacidad .5, `cursor: not-allowed` |
| Loading | Mensaje "Importando…" con `.result.warn` |
| Error / Success / Warning | `.result.err / .ok / .warn` (color + texto, no solo color) |
| Selected | Opción activa del selector nativo |

## 6. Accesibilidad (WCAG 2.2 AA)

- Enlace "Ir al contenido" (`.skip-link`) y `main#main`.
- Todos los controles tienen `label`; la tabla y los gráficos tienen nombre accesible; resultados y toast usan `role="status"`.
- Foco visible en todo; navegación por teclado completa. El input de archivo sigue siendo enfocable.
- Áreas táctiles de 44 px en móvil.
- Respeta `prefers-reduced-motion` y `prefers-color-scheme`.
- Las fechas usan el selector nativo, que muestra el formato del idioma del navegador.

## 7. Convenciones CSS

- Un solo archivo `styles.css`, ordenado en 9 secciones numeradas: tokens, base, tipografía, layout, componentes, formularios, visualizaciones, navegación y estados, responsive.
- Variables con prefijo: `--color-*`, `--text-*`, `--space-*`, `--radius*`, `--shadow-*`, `--chart-*`.
- Clases cortas en minúscula y con guion. Sin selectores de más de 3 niveles. Sin IDs para estilos (salvo `#chart-month` en móvil).
- Colores solo desde tokens. En JS, los gráficos usan clases CSS o `var(--chart-n)`, no hex.
- `!important` solo en `.hidden` (utilidad para ocultar).
- Todo componente nuevo debe: usar tokens, tener los estados de la sección 5, probarse en claro/oscuro y a 390 px de ancho.
