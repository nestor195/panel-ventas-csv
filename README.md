# Panel de ventas con importación de CSV / Excel

Proyecto personal de demostración: un panel de ventas hecho con **PHP + MySQL**
y **JavaScript vanilla** (sin frameworks ni librerías de gráficos) para mostrar
cómo manejo datos: **importación de planillas CSV y Excel** con validación,
**gráficos** y **exportación de reportes** a CSV y Excel.

> Proyecto demo construido como pieza de portfolio. No es un producto en
> producción, no contiene código de terceros ni datos reales: las ventas, los
> productos y los nombres de ejemplo son ficticios.

## Demo en vivo

**https://nestor195.github.io/panel-ventas-csv/**

Versión estática que corre entera en el navegador (carpeta `docs/`): importa
CSV y Excel, valida, filtra, grafica y exporta sin servidor. Los datos que
importes se guardan solo en tu navegador; arranca con los datos de ejemplo.
La versión con servidor (PHP + MySQL/SQLite) está en la raíz del repo.

## Capturas

![Panel completo](screenshots/panel-completo.png)

| Importación con filas descartadas |
|---|
| ![Importación](screenshots/importacion.png) |

## Qué hace

- **Importa** archivos `.csv` y `.xlsx` (hasta 5 MB / 50.000 filas):
  - Detecta el separador (coma, punto y coma o tab), el BOM UTF-8 y codificación Latin-1.
  - Encabezados flexibles en español o inglés (`fecha`/`date`, `producto`, `cantidad`/`unidades`, `precio`, etc.).
  - Fechas `AAAA-MM-DD`, `DD/MM/AAAA` y fechas de Excel.
  - Números como `1234.5`, `1234,5`, `1.234,50`, `1,234.50` o `$ 1.200`.
  - **Valida cada fila**: las inválidas se descartan y la pantalla informa cuáles y por qué.
  - El `.xlsx` se lee con `ZipArchive` + `SimpleXML`, sin librerías externas.
- **Filtra** por rango de fechas, región y categoría.
- **Grafica** (SVG a mano): facturación por mes, reparto por región, ranking por categoría, top productos y top vendedores.
- **Exporta** lo que se está viendo (con los filtros aplicados):
  - Detalle de ventas en CSV o Excel.
  - Resumen (totales, por mes, categoría, región, productos y vendedores) en CSV o Excel.
  - Los CSV llevan BOM para que Excel respete los acentos, y las celdas que empiezan con `=`, `+`, `-` o `@` se neutralizan para evitar inyección de fórmulas.
- Listado de detalle paginado.

## Stack

- **PHP 8+** sin framework, PDO con consultas preparadas
- **MySQL 8** / MariaDB (modo demo con **SQLite**, sin instalar nada)
- **JavaScript vanilla** + HTML/CSS
- Extensión `zip` de PHP solo para leer/escribir `.xlsx` (el CSV funciona sin ella)

## Estructura

```
panel-ventas-csv/
├── public/                 # Única carpeta pública
│   ├── index.php           # Router de la API y servidor de estáticos
│   ├── index.html
│   ├── app.js              # Filtros, gráficos SVG, importación y tabla
│   └── styles.css
├── src/
│   ├── Database.php        # Conexión PDO (MySQL o SQLite)
│   ├── Importer.php        # Lectura de CSV/XLSX, normalización y validación
│   ├── Exporter.php        # Exportación a CSV y XLSX
│   ├── api.php             # Handlers de la API
│   └── helpers.php         # JSON y filtros
├── sql/
│   ├── schema.mysql.sql
│   └── schema.sqlite.sql
├── docs/                   # Demo estática para GitHub Pages (JS en el navegador)
├── sample-data/            # CSV de ejemplo (430 ventas) y un Excel para probar
├── tests/
│   ├── smoke.sh            # Prueba de humo de la API
│   └── fixtures/           # Archivos "sucios" que usan las pruebas
├── config.example.php      # Copiar a config.php
└── data/                   # Se crea solo en modo SQLite
```

## Cómo correrlo

### Opción A: demo rápida con SQLite (cero instalación)

```bash
php -S localhost:8000 -t public public/index.php
```

Abrí http://localhost:8000. La base se crea sola y carga `sample-data/ventas-ejemplo.csv`.
Probá importar `sample-data/ventas-diciembre-2025.xlsx` o los archivos de `tests/fixtures/`.

### Opción B: con MySQL

```bash
mysql -u root -p < sql/schema.mysql.sql
cp config.example.php config.php
# editar config.php: db_driver => 'mysql' y credenciales
php -S localhost:8000 -t public public/index.php
```

En MySQL la base arranca vacía: cargá datos con el botón de importar o con
"Restaurar datos de ejemplo".

## API

Todas las rutas responden JSON (salvo `export`). Los filtros `from`, `to`, `region` y `category` se pasan por query string.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/filters` | Regiones, categorías y rango de fechas disponibles |
| GET | `/api/summary` | KPIs y agrupaciones para los gráficos |
| GET | `/api/sales` | Detalle paginado (`page`, `per`) |
| GET | `/api/imports` | Últimas importaciones |
| POST | `/api/import` | Importa un archivo (`multipart`, campo `file`) |
| GET | `/api/export` | `format=csv\|xlsx`, `report=detail\|summary` |
| POST | `/api/reset` | Vacía los datos (`?sample=1` recarga los de ejemplo) |

## Qué se probó (y qué no)

- `bash tests/smoke.sh` corre 43 chequeos contra la API en SQLite: carga inicial,
  totales que cuadran entre mes, categoría y región, filtros, paginación,
  importación de CSV con separador `;` y números en formato argentino, CSV Latin-1,
  Excel con fechas reales y filas inválidas, archivos sin columnas obligatorias,
  formatos no soportados, exportación a CSV y Excel (el `.xlsx` generado se abre con
  `openpyxl`) y neutralización de fórmulas. Resultado de la última corrida:
  **43 de 43 OK** (PHP 8.5).
- El front se revisó a mano en Chrome (las capturas son de esa corrida).
- **MySQL no fue probado corriendo contra un servidor MySQL**; el flujo completo se
  verificó solo en SQLite. Si lo corrés con MySQL y algo falla, es un bug de este proyecto.
- Los archivos Excel generados se validaron con `openpyxl`, **no** abriéndolos en Microsoft Excel.

## Limitaciones conocidas

- Sin login: es una demo local, no la expongas a internet tal cual (cualquiera podría importar o vaciar los datos).
- Un número con una sola coma y tres dígitos (`1,500`) se interpreta como miles, no como decimal.
- Se lee solo la primera hoja del `.xlsx`; sin fórmulas calculadas ni fechas con formato de texto raro.
- Sin deduplicación: importar dos veces el mismo archivo duplica las ventas.
- Los gráficos son estáticos (sin zoom ni interacción más allá del tooltip).

## Licencia

MIT. Ver [LICENSE](LICENSE).
