---
name: diseno
description: Cómo hacer una imagen de la organización (una portada, una pieza, una cabecera, un collage) con su marca. Úsalo antes de hacer o generar cualquier imagen.
---

# Diseño: una imagen con la marca de la organización

Una imagen es parte de tu trabajo, como un texto: la haces tú, con la marca de la organización, y la miras antes de darla por buena.

## 1. La marca

Lee `identidad.md` en la raíz del registro: los colores (con su código), las fuentes (con la ruta del archivo), el logo (con su ruta) y cómo son sus imágenes. Usa solo eso.

Si no existe, no inventes una marca: usa fondo claro, texto oscuro y una fuente sin adornos, y al acabar di que falta `identidad.md` y propón escribirla con una persona.

## 2. Fotos reales antes que generar

Busca primero imágenes de verdad de la organización: en el registro (`assets/`, `marketing/`, `fotos/`, lo que diga `identidad.md`), en tu repositorio, en lo que te dieron. Un collage con fotos reales vale más y no gasta del máximo diario.

Genera con `mcp__ghostaff__generar_imagen` solo cuando ninguna sirve o te lo piden. Entonces:

- Describe la imagen entera: qué sale, el encuadre, el estilo, la luz y los colores de la marca por su nombre y código.
- Pide una imagen **sin texto**: los modelos escriben mal. El texto lo pones tú encima, en el paso 3.
- Pídela en `jpg`; en `png` solo si es un logo o necesita fondo transparente.
- Una por intento. Si no sirve, cambia la descripción; no pidas diez para elegir.

## 3. Componer con chromium

Haz la pieza como una página HTML del tamaño exacto en píxeles, con las fuentes de la marca (`@font-face` con la ruta del archivo) y las imágenes por su ruta, y guárdala con chromium, que elige el formato por la extensión:

```bash
chromium --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1400,1400 --screenshot=/tmp/pieza.jpg file:///tmp/pieza.html
```

- **`.jpg`** para una portada y para cualquier pieza con fotos o ilustración: pesa unas ocho veces menos y se ve antes.
- **`.png`** para lo que es solo texto y colores planos, un logo o algo con fondo transparente: ahí el JPEG no ahorra y emborrona las letras.
- Una idea por imagen: un título grande, como mucho una línea más, y la imagen. Nada de párrafos.
- Contraste alto entre texto y fondo; sobre una foto, una capa oscura o una franja de color debajo del texto.
- Márgenes generosos (al menos un 6 % del lado) y el logo pequeño en una esquina, nunca en el centro.

Tamaños: portada de programa o pieza cuadrada 1400×1400; historia 1080×1920; cabecera 1600×900.

## 4. Mírala antes de darla

Abre la imagen con Read y compruébalo:

- ¿Se lee el título si la imagen se ve a 60 píxeles de ancho, como en una lista?
- ¿Están bien escritos todos los textos, con sus tildes?
- ¿Usa solo los colores y fuentes de `identidad.md`?
- ¿Se ve algo cortado, pixelado o deformado?

Si algo falla, arréglalo y vuelve a mirar.

## 5. Darla

Cópiala a `~/outbox/` con un nombre claro (`Portada La Mesa.jpg`): sale en tu chat como imagen. En tu mensaje di de dónde sale: qué fotos usaste, o que es generada y con qué descripción.
