# Original user-supplied motion prompt

This file preserves the supplied specification. The integrated implementation rules are in `09_MOTION_SPECIFICATION.md`.

# SYSTEM ROLE & DESIGN ARCHITECTURE DIRECTIVE

Act as a Principal UI/UX Engineer and Motion Design Specialist. Build a modern, domain-agnostic application interface governed by **Spatial & Physics-Based Motion Design** and **Soft Realism (Neumorphism-lite)** aesthetics. 

Instead of hard page cuts or abrupt route transitions, every view, state change, and customization step must evolve seamlessly around a **single central visual focal axis**. All components must remain modular and generic so they can adapt to any product, item, or customizable entity.

---

## 1. SPATIAL GRID, COLOR TOKENS & ELEVATION SYSTEM

### A. Layout & Central Focal Axis
- **Focal Anchor:** Align the primary interactive subject/preview container along a unified vertical center axis (`X: 50%, Y: 35%` on mobile/viewport).
- **Card Grid Architecture:** In catalog/grid views, avoid hard CSS borders (`border: none`). Separate cards from the canvas using subtle tonal contrast (`surface-card` slightly brighter than `surface-canvas`) with soft rounded corners (`border-radius: 16px` to `24px`).

### B. Color System (Warm Soft Neutral Palette)
- **Canvas Background (`--bg-canvas`):** Warm light neutral gradient (`linear-gradient(180deg, #F2F0EE 0%, #EAE6E3 100%)`). Never use pure `#FFFFFF` as the base canvas so highlights and ambient shadows remain legible.
- **Card Surface (`--bg-card`):** `#F7F6F5` with subtle inner highlight (`inset 0 1px 0 rgba(255,255,255,0.8)`).
- **Primary Accent (`--accent-primary`):** Warm earthy terracotta/mocha (`#B38E7D`) for active states, primary CTAs, brand emblems, and selection rings.
- **Typography Hierarchy:**
  - Primary Headings: Deep Charcoal (`#2C2C2C`), tight tracking (`-0.02em`).
  - Secondary/Metadata: Muted Warm Gray (`#7A7A7A`).

---

## 2. LIGHTING PHYSICS & MULTI-LAYERED SHADOW SYSTEM

Simulate a **90-degree Top-Down Virtual Light Source**. Every elevated element must implement dual-layer depth physics:

1. **Main Viewport / Device Frame:**
   - `box-shadow: 0 30px 60px -15px rgba(0, 0, 0, 0.25);`
2. **Primary Physical Subjects / Containers (Contact + Cast Shadow):**
   - Layer 1 (Contact Shadow - tight & dark): `0 6px 12px rgba(0, 0, 0, 0.22)`
   - Layer 2 (Ambient Cast Shadow - wide & soft): `0 20px 35px rgba(0, 0, 0, 0.14)`
3. **Lightweight / Outer Packaging Elements:**
   - Soft elliptical ground shadow beneath the base only (`filter: blur(20px)`, `opacity: 0.15`), zero harsh side shadows.
4. **Interactive Swatches / Option Selectors:**
   - Unselected: Flat surface.
   - Active/Selected: Surrounded by an outer gap ring (`outline: 2px solid #B38E7D; outline-offset: 3px;`) + subtle lift shadow (`0 4px 10px rgba(0, 0, 0, 0.12)`).
5. **Floating Action Button (FAB) & Primary CTAs:**
   - Colored ambient glow shadow matching the button hue: `box-shadow: 0 8px 20px rgba(179, 142, 125, 0.35);`

---

## 3. CHOREOGRAPHY, TRANSITIONS & MICRO-INTERACTIONS

Implement the following 4-stage motion choreography step-by-step:

### Stage 1: Shared Element Transition (Grid Card -> Detail Stage)
- **Trigger:** User taps any item card in the grid.
- **Card Morph:** The selected card's background container smoothly expands (`layoutId` / FLIP animation) to fill the viewport while surrounding sibling cards fade out (`opacity: 0`, `scale: 0.95`).
- **Subject Elevation:** The item's visual asset smoothly scales up (`scale: 1.0 -> 1.55`) and glides into the upper-center focal anchor `(50%, 35%)` without unmounting.
- **Staggered Content Entrance:** Title, subtitle, and customization controls slide up from below (`translateY: 30px -> 0`, `opacity: 0 -> 1`) with a `50ms` stagger delay per element.

### Stage 2: Sequential Multi-Layer Assembly (Step-by-Step Customization)
Design a multi-step customization flow (e.g., Step 1: Base/Accessory, Step 2: Primary Enclosure, Step 3: Outer Carrier/Finalization) where layers assemble around the central subject in 3D space:
- **Layer 1 (Backing / Base Accessory):**
  - Emerges from *behind* the subject (`z-index` lower) with an elastic scale-up (`scale: 0.6 -> 1.0`, `opacity: 0 -> 1`).
  - **Variant/Color Switching:** When selecting options (swatches), execute a smooth cross-dissolve (`250ms`) paired with a subtle tactile pulse (`scale: 0.97 -> 1.0`).
- **Layer 2 (3D Perspective Enclosure / Box Folding):**
  - Activate CSS/3D perspective (`perspective: 1000px`, `transform-style: preserve-3d`).
  - Surrounding walls/flaps unfold outward first behind the subject, then fold inward along `rotateX` and `rotateY` axes to encapsulate Layer 1 and the core item.
  - A top cover/lid slides in from the upper/side axis (`translateY` / `translateZ`) to seal the enclosure cleanly.
- **Layer 3 (Outer Carrier / Final Packaging Wrap):**
  - The sealed enclosure scales down smoothly (`scale: 1.0 -> 0.55`) to fit the proportions of the outer carrier.
  - Simultaneously, the outer carrier unfolds from behind and wraps forward around the scaled-down enclosure, followed by a subtle brand mark/emblem reveal (`scale: 0.9 -> 1.0`, `opacity: 0 -> 1`).

### Stage 3: Bottom Sheet Drawer & Cart Drop Physics
- **Trigger:** Completion of the final assembly step.
- **Drawer Entrance:** A clean white bottom sheet slides upward from the bottom edge (`translateY: 100% -> 0`).
- **Item Drop Animation:** A miniature thumbnail of the configured item drops from above into the drawer slot with damped gravity physics (`translateY: -40px -> 0`, `scale: 1.2 -> 1.0`).
- **Morph to Action Pill:** After a brief confirmation beat (`400ms`), the drawer smoothly contracts horizontally into a floating rounded action pill button (e.g., `PROCEED / CHECKOUT`).

### Stage 4: Tactile Micro-Interactions
- **Touch Feedback:** Subtle radial ripple (`rgba(0, 0, 0, 0.18)`) on tap/click with slight active press compression (`scale: 0.96`).
- **Vertical Text Ticker on Step Buttons:** When progressing between steps (e.g., `1/2 NEXT` -> `2/2 NEXT`), the old label exits upward (`translateY: 0 -> -15px`, `opacity: 0`) while the new label enters from below (`translateY: 15px -> 0`, `opacity: 1`), accompanied by smooth horizontal width auto-morphing of the button container.
- **Persistent Scroll FAB:** During vertical scrolling in catalog views, keep a circular floating action button anchored at the bottom center, transitioning smoothly between neutral gray and the warm accent color (`#B38E7D`) on interaction.

---

## 4. MOTION EASING & PHYSICS CURVES (STRICT CONSTANTS)

Use these exact timing and spring configurations across the codebase:
- **Spatial Morphing & Card Expansion:** `cubic-bezier(0.22, 1, 0.36, 1)` | Duration: `550ms - 650ms`
- **3D Folding & Assembly Physics:** Spring (`stiffness: 260`, `damping: 28`, `mass: 1`) — fast, crisp, zero excessive bounce.
- **Text Tickers, Swatches & Micro-interactions:** `cubic-bezier(0.4, 0, 0.2, 1)` | Duration: `250ms - 350ms`

---

## 5. TECHNICAL IMPLEMENTATION REQUIREMENTS
- Ensure 60fps performance by animating GPU-composited properties (`transform`, `opacity`, `clip-path`) rather than layout-thrashing properties (`top`, `left`, `width`, `height`).
- Structure the state machine cleanly (`GRID_VIEW` -> `CUSTOMIZE_STEP_1` -> `CUSTOMIZE_STEP_2` -> `PACKAGING_FINAL` -> `ACTION_READY`) so any user data, product images, or custom 3D/2.5D assets can be swapped via a single configuration object.
