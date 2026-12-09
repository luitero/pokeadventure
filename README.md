# PokéIdle 200 (PWA Personal)

Tu juego personal de Pokémon Idle en pixel-art, con escala de poder de **Nivel 1 a 200** repartida en las **9 regiones** (Kanto a Paldea), cambio instantáneo entre **🤖 AUTO** y **🎮 MANUAL**, progreso offline y guardado exportable entre iPhone y Android.

## Cómo subirlo y jugarlo en 2 minutos

### Opción A: GitHub Pages (público, igual que PixelControl)
1. Descomprime este ZIP.
2. Crea un repositorio nuevo en GitHub (por ejemplo `pokeidle200`).
3. Pulsa **Add file → Upload files** y arrastra **el contenido interno** de la carpeta `mi-poke-idle` (`index.html`, `manifest.json`, `sw.js`, `css/`, `js/`, `data/`, `assets/`).
4. Ve a **Settings → Pages → Deploy from a branch (`main` / `/root`)** y guarda.
5. Abre la URL en Safari (iPhone) o Chrome (Samsung) y pulsa **Añadir a pantalla de inicio**.

### Opción B: 100 % Privado con Cloudflare Pages (Gratis)
1. Sube la carpeta a un repositorio **privado** en GitHub.
2. Entra en `pages.cloudflare.com`, conecta tu repositorio privado y despliega sin comandos de compilación (directorio raíz `/`).

## Cómo añadir tus propios sprites, mapas y ajustes sin romper el motor
* **Sprites propios:** Mete imágenes PNG en `assets/sprites/pokemon/` con el número de 4 dígitos (ejemplo: `0025.png` y `0025_shiny.png` para Pikachu). Si no existe el archivo local, el juego usa automáticamente PokéAPI como respaldo.
* **Ajustar dificultad / Nivel 200 / Ratio Shiny:** Edita `data/config.json`.
* **Añadir o editar rutas y regiones:** Edita `data/regions.json` y añade tus mapas JSON en `data/maps/`.
