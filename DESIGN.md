---
name: Redeco
description: Red de compras comunitarias. Compras colectivas por bulto entre vecinos, puntos de retiro y gestión de la red.
colors:
  verde-comunitario: "#006b4d"
  verde-comunitario-profundo: "#005e44"
  verde-suave: "#e6f4f0"
  azul-profundo: "#002d4b"
  fondo-app: "#f8fafc"
  superficie: "#ffffff"
  superficie-suave: "#f1f5f9"
  borde: "#e2e8f0"
  tinta: "#0f172a"
  tinta-suave: "#475569"
  tinta-tenue: "#64748b"
  ambar-aviso: "#b45309"
  rojo-error: "#dc2626"
  rojo-suave: "#fef2f2"
  rojo-borde: "#fca5a5"
typography:
  wordmark:
    fontFamily: "Righteous, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 400
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
rounded:
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  header:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.azul-profundo}"
    typography: "{typography.wordmark}"
    height: "56px"
  card:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.xl}"
    padding: "{spacing.lg}"
  list-row:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.lg}"
    padding: "{spacing.md}"
  list-row-hover:
    backgroundColor: "{colors.fondo-app}"
  input:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.xl}"
    height: "56px"
  input-compact:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.lg}"
    height: "40px"
  button-danger:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.rojo-error}"
    rounded: "{rounded.lg}"
---

# Design System: Redeco

> **Estado:** documento derivado del código existente (auditoría del 1 de enero de 2027). Los valores de color, radios y sombras son los observados. Los nombres de los colores, el concepto rector y las reglas marcadas como *propuesta* son decisiones nuevas que deben confirmarse.

## Overview

**Creative North Star: "El Almacén de Confianza"**

Redeco se comporta como un comercio de barrio serio: ordenado, claro y sin sorpresas. El vecino de Córdoba que paga con tarjeta y retira un bulto necesita entender en todo momento cuánto paga, en qué estado está su compra y qué tiene que hacer. La interfaz prioriza esa claridad por sobre el efecto visual.

La identidad se apoya en dos tintas: un verde comunitario para la acción y la marca, y un azul profundo para la estructura y el texto de navegación. Sobre ellas, una escala de grises azulados (slate) ordena las superficies. La personalidad aparece en un solo lugar, el logotipo tipográfico, y el resto es deliberadamente sobrio.

**Key Characteristics:**
- Fondo claro, superficies blancas separadas por bordes finos y no por sombras fuertes.
- Un verde para acciones y marca, un azul para estructura, ningún tercer acento.
- Esquinas redondeadas generosas en tarjetas y campos, coherentes entre roles.
- Tipografía de marca solo en títulos y logotipo, tipografía neutra en todo lo demás.
- Mobile-first para `CLIENTE`; contenedores amplios para `ADMIN` y `NODO`.

## Colors

Paleta de dos tintas sobre neutros fríos. El verde comunica acción y pertenencia, el azul comunica orden.

### Primary
- **Verde Comunitario** (#006b4d): color de marca y de acción principal. Botones primarios, títulos del header, foco de campos, selección de texto, estados de éxito. Variante de presión **Verde Comunitario Profundo** (#005e44).
- **Verde Suave** (#e6f4f0): fondo de insignias, resaltados y estados positivos de baja intensidad.

### Secondary
- **Azul Profundo** (#002d4b): íconos y controles del header, texto de navegación y encabezados de estructura.

### Neutral
- **Fondo de App** (#f8fafc): fondo general de todas las vistas.
- **Superficie** (#ffffff): tarjetas, header, campos.
- **Superficie Suave** (#f1f5f9): avatares, áreas hundidas, filas alternas.
- **Borde** (#e2e8f0): contorno estándar de tarjetas, campos y separadores.
- **Tinta** (#0f172a): texto principal.
- **Tinta Suave** (#475569): texto secundario y etiquetas.
- **Tinta Tenue** (#64748b): texto terciario, metadatos y ayudas.

### Estado
- **Ámbar de Aviso** (#b45309): advertencias y reservas próximas a vencer.
- **Rojo de Error** (#dc2626): errores, acciones destructivas y cierre de sesión. Acompañado de **Rojo Suave** (#fef2f2) como fondo y **Rojo Borde** (#fca5a5) como contorno.

- **Línea Fuerte** (`line-strong`, #cbd5e1): bordes de controles y botones de contorno. **Rojo Profundo** (`danger-deep`, #b91c1c): texto sobre Rojo Suave.

### Doctrina de estados
Cuatro tonos semánticos, nunca colores por estado: **positivo** (verde suave: completado, confirmado, listo), **progreso** (azul suave: en proceso, en camino), **atención** (ámbar: abierto, pago retenido) y **negativo** (rojo suave: cancelado). Lo terminado sin acción queda **neutro**. Implementado en `buyGroupStatusClass` y `stockBadgeClass`. Los gráficos toman su paleta de `categoricalPalette()` (`brand-colors.util.ts`).

### Named Rules
**La Regla de las Dos Tintas.** Verde para actuar, azul para estructurar. Ningún tercer color de acento entra a la interfaz; el azul `#3b82f6` y el rojo `#eb445a` de Ionic quedan fuera del sistema.

**La Regla del Token.** El color se toma de un token (`var(--ion-color-primary)`, `var(--redeco-border)` o su equivalente en Tailwind), nunca se escribe como hex en una plantilla. *(Aplicada: las plantillas y estilos de `src/app` ya no contienen hex ni grises `slate`.)*

## Typography

**Fuente de marca:** Righteous (sans-serif), cargada desde Google Fonts. De carácter redondeado y con personalidad, se reserva para el logotipo y los títulos del header.
**Fuente de texto:** Outfit (400, 700, 900), ya cargada en `index.html`. *(Propuesta: hoy no se aplica con ningún `font-family` y el texto cae a la fuente por defecto de Ionic.)*

### Hierarchy
- **Wordmark / Título de header** (Righteous, 1.125rem en móvil y 1.25rem desde `sm`, tracking ajustado): nombre de la pantalla, centrado, en verde comunitario.
- **Cuerpo** (Outfit 400, 0.875rem, interlineado 1.5): texto general y contenido de tarjetas.
- **Etiqueta** (Outfit 700, 0.75rem): encabezados de campo, botones pequeños, insignias.
- **Cifras monetarias**: siempre con `tabular-nums` para alinear montos.

### Named Rules
**La Regla del Piso de Lectura.** Ningún texto por debajo de 11 px. *(Aplicada.)*

## Layout

Mobile-first. `CLIENTE` ocupa el ancho del teléfono y llega hasta `max-w-5xl` en escritorio; `ADMIN` y `NODO` usan contenedores de backoffice `max-w-7xl` con grillas de 2 a 3 columnas desde `md`. Puntos de quiebre de Tailwind por defecto (`sm` 640 px, `md` 768 px, `lg` 1024 px).

El ritmo de espaciado se construye sobre múltiplos de 4 px: separaciones internas de 8 px (`gap-2`) y 12 px (`gap-3`), y relleno de tarjeta de 16 px (`p-4`). Son los valores más usados en las vistas actuales.

## Elevation & Depth

Diseño casi plano: la profundidad se construye con **bordes finos y capas tonales** (fondo gris muy claro, superficies blancas), no con sombras.

**Shadow Vocabulary:**
- **Sutil** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`, `shadow-sm`): filas de lista y tarjetas interactivas. Es la única sombra recurrente.
- **Ninguna**: `.redeco-card` no lleva sombra, solo borde.

**La Regla del Borde Primero.** Una superficie se separa del fondo con un borde de 1 px (`#e2e8f0`), y solo si es interactiva suma la sombra sutil.

## Shapes

Esquinas redondeadas y consistentes, con una escala corta:
- **16 px** (`rounded-2xl`, `.redeco-card`): tarjetas y campos de formulario grandes.
- **12 px** (`rounded-xl`): filas de lista, campos compactos, botones.
- **8 px** (`rounded-lg`): elementos pequeños.
- **Círculo completo**: avatares e insignias redondas.

Bordes siempre de 1 px. Los valores arbitrarios (`rounded-[18px]`, `rounded-[20px]`, `rounded-[8px]`) son desviaciones a eliminar.

## Components

### Header
Barra blanca de 56 px con borde inferior slate, título de pantalla centrado en Righteous y verde comunitario, acciones en azul profundo. El cierre de sesión se muestra en rojo de error. Un único componente compartido (`app-header`) en 16 páginas.

### Tarjeta (`.redeco-card`)
Superficie blanca, borde de 1 px, esquinas de 16 px, sin sombra, relleno de 16 px y separación interna de 12 px. Es la tarjeta base del sistema.

### Fila de lista
Blanca, esquinas de 12 px, borde `slate-100` y sombra sutil. Al pasar el cursor pasa a fondo de app; al presionar se reduce a 98 % de escala para dar respuesta táctil.

### Campo de formulario
Variante grande: 56 px de alto, esquinas de 16 px, borde que pasa a verde comunitario al recibir foco. Variante compacta: 40 px de alto, esquinas de 12 px y anillo de foco verde de 2 px. Siempre dentro de formularios reactivos.

### Botón destructivo
Texto en rojo de error con contorno en rojo borde, sin relleno. Los botones primarios usan `ion-button` con el color `primary`.

## Do's and Don'ts

### Do:
- **Do** usar verde `#006b4d` solo para acciones principales, marca y estados de éxito.
- **Do** usar azul `#002d4b` para íconos y controles estructurales del header.
- **Do** separar superficies con bordes de 1 px `#e2e8f0` antes de recurrir a una sombra.
- **Do** usar esquinas de 16 px en tarjetas y de 12 px en filas y campos compactos.
- **Do** mostrar montos con `tabular-nums`.
- **Do** mantener el foco visible: contorno de 2 px en verde con separación de 2 px (`:focus-visible` global).

### Don't:
- **Don't** escribir un hex en una plantilla si existe un token equivalente.
- **Don't** introducir otro rojo (`#eb445a`), otro azul (`#3b82f6`) ni otra escala de grises (`#e8e8e8`, `#666666`, `#333333`, `#bbbbbb`).
- **Don't** usar `--ion-color-success` igual a `primary` para comunicar éxito y marca a la vez sin distinguirlos. *(Propuesta: decidir si el éxito merece un verde propio.)*
- **Don't** usar texto menor a 11 px.
- **Don't** usar sombras medias o fuertes para jerarquizar: la jerarquía se logra con borde, tamaño y tinta.
- **Don't** escribir el nombre de la marca en plural ni con `s` final: siempre **Redeco**.
