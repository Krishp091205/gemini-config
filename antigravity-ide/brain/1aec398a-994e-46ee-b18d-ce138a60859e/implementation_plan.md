# Iron Pulse Gym — Premium UI/UX Redesign

Transform the existing gym website into a world-class, dark luxury fitness brand with glassmorphism, advanced animations, cinematic hero, and a polished premium feel — while preserving 100% of existing functionality, JS logic, IDs, classes, and routing.

## Scope Summary

| File | Action |
|---|---|
| `css/main.css` | Complete rewrite — new design system, all shared components |
| `css/about.css` | Complete rewrite — premium about page styles |
| `css/gallery.css` | Complete rewrite — premium gallery styles |
| `Index.html` | Structural enhancements — hero stat cards, programs section, trainers section, testimonials section, enhanced contact |
| `about.html` | Structural enhancement — richer trainer cards, timeline |
| `Gallary.html` | Minor — glassmorphism banner, enhanced filter buttons |
| `js/main.js` | No changes — all existing logic preserved |
| `css/auth.css` / `css/member.css` | No changes — auth/member pages untouched |

---

## Design System

### Colors
- `--bg: #0B0B0B` — matte black background
- `--bg-alt: #111111` — card/section alternates
- `--surface: #161616` — card surfaces
- `--surface-2: #1E1E1E` — elevated surfaces
- `--primary: #FF6B00` — vibrant orange accent
- `--primary-2: #FF8C38` — lighter orange for gradients
- `--text: #FFFFFF` — primary text
- `--text-muted: #888888` — secondary text
- `--border: rgba(255,255,255,0.08)` — subtle borders
- `--glass: rgba(255,255,255,0.04)` — glassmorphism fill

### Typography
- **Headings**: Bebas Neue (condensed, bold, uppercase)
- **Body**: Poppins (300/400/500/600/700/800)
- Add **Inter** as fallback for body

### Spacing (8px grid)
- Section padding: `100px 6%`
- Card padding: `32px`
- Component gap: `24px / 32px / 48px`

### Radius
- Cards: `20px`
- Buttons: `50px (pill)`
- Badges/chips: `50px`

---

## Key New UI Elements

### Hero (Index.html)
- Full-screen split layout: text left, cinematic athlete image right with glowing aura
- Floating animated stat cards (2500+ Members, 4.9★ Rating, 98% Satisfaction, 10+ Years)
- Animated particles/orbs in background
- Orange gradient glow behind athlete

### Programs Section (NEW — Index.html)
- 3 program cards: Strength, Cardio, HIIT — glassmorphism style
- Orange top border accent, hover lift + glow

### Trainers Section (NEW — Index.html)
- 3 trainer cards with real Unsplash photos
- Name, specialty, social icons

### Testimonials Section (NEW — Index.html)
- 3 testimonial cards with star ratings, quote, member name/photo

### Enhanced Contact (Index.html)
- Card-based info boxes (Email, Phone, Address)
- Subtle orange glow on hover

### Navigation
- Transparent → frosted glass on scroll
- Rounded pill nav links with active indicator
- Animated hamburger → X on mobile

---

## Proposed Changes

### `css/main.css`
Complete rewrite. Key improvements:
- Updated CSS custom properties (matte black palette, richer variables)
- Upgraded header: larger glass effect, pill nav with active dot indicator
- Full-screen split hero with stat cards, animated glow orbs
- Programs cards (glassmorphism, orange top border)
- Trainer cards (image, name, specialty badges)
- Testimonial cards (stars, quote, avatar)
- Enhanced stat counters with glass cards
- Home gallery cards: larger, more cinematic with gradient overlays
- Enhanced contact: card-based layout, icon boxes
- Premium footer with divider, glow, newsletter-style layout
- All existing classes preserved (`.reveal`, `.gallery-card`, `.card-1`–`.card-6`, `.stat-number`, `.hero`, `.features`, `.feature-box`, `.primary-btn`, `.secondary-btn`, `.login-btn-outline`, `.join-btn`, `.menu-toggle`, `.mobile-join`, `.stat`, `.gallery-label`, `.toast`, `.fade-in`)

### `css/about.css`
Premium rewrite:
- About banner: full parallax-style cinematic header
- Quote box: premium glassmorphism style with large quote mark
- Experience card: glowing top border gradient
- Facility section: enhanced with icon list
- Team gallery: rounded cards with name/role overlays

### `css/gallery.css`
Premium rewrite:
- Banner: cinematic with gradient text
- Filter bar: floating pill style with glow active state
- Gallery grid: larger cards, deeper overlay, scale + border glow on hover
- Lightbox: cinematic black bg with rounded image

### `Index.html`
Structural additions (keeping all existing sections):
- Hero: add `.hero-stats` row of 4 floating stat cards below buttons
- Add new `<section class="programs">` between Features and About
- Add new `<section class="trainers">` between Statistics and Gallery
- Add new `<section class="testimonials">` between Gallery and Contact
- Enhanced contact section: wrap in card grid layout

### `about.html`
Minor structural additions:
- Trainer cards: add name/specialty overlay beneath images in the team gallery

### `Gallary.html`
No structural changes needed — CSS handles visual upgrade.

---

## Preserved Functionality Checklist

- [x] All `id` attributes unchanged (`heroStatus`, `headerActions`, `primary-nav`, `contact`, `gallery`, `about`, `memberName`, `memberPlan`, `standaloneLoginForm`, `standaloneSignupForm`, etc.)
- [x] All JS-targeted classes unchanged (`.menu-toggle`, `.reveal`, `.stat-number[data-target]`, `.gallery-filter button`, `.gallery-item`, `.lightbox`, `.gallery-card`, `.card-1`–`.card-6`, `.toast-container`, `.progress-fill[data-width]`, `.plan-pill-option`, `.form-step`, `.step-item`, `.step-connector`, `.toggle-password`)
- [x] All page routes unchanged
- [x] All form IDs and submit handlers unchanged
- [x] All `data-*` attributes preserved
- [x] `main.js` not modified

---

## Verification Plan

### Manual Verification
- Open `Index.html` in browser — check hero, new sections, animations, scroll reveal
- Check mobile view (320px, 375px, 768px breakpoints)
- Test menu toggle opens/closes, nav links work
- Test counter animations trigger on scroll
- Test gallery cards link to Gallary.html
- Open `about.html` — verify all sections render correctly
- Open `Gallary.html` — verify filter buttons, lightbox, responsive grid
- Navigate to `Login.html`, `Signup.html`, `Member.html` — verify auth/member pages unaffected
