/**
 * The bundled default site icon (a 64x64 black-and-gold book PNG), served
 * at /favicon.ico until an admin configures one. Embedded as base64 so the
 * resource route owns the bytes — a file in public/ would be answered by
 * express.static first and pinned in browsers (research R17).
 */

export const DEFAULT_FAVICON_CONTENT_TYPE = 'image/png';

export const DEFAULT_FAVICON_BYTES: Uint8Array = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAACXBIWXMAAAsTAAALEwEAmpwYAAACoUlEQVR4nO1bTWsUQRDtv5DtXt1M10z3JgsRJSsoGAKGTUAPogYPnj15Udf1IHjVP+AhEtB8EMEgiChKgkaPgiBB2IOXrIoi5hfk42aWkl6yGjPskGTH1M50N7zD9OnV66rq6mKKsYjV090VaMheV5K/USBqGvi6BoGdDb5uuBrOeciUe70un+12AWSkAjGhQWzQG9Q26gr4U6UO6h0Zr4BfUMDXOoB4rFAgVrXPRyON11LcMIpRk/2f3qClqLQ8eZ1u4/+KsN0TCjIDaXT7qHDwfe5tcX0+Q01q30WQfGrLVZeKbL9bbBjPN4mv0gFkSBAAv2bcf4GaCB34K6Yk/0pPhAYKRI3ZlP3DAvA1Rk2CGoyaADUYNQFqMGoCiRVgeX6kLXx5VsK39wbw1qU+LF/U+Pj2IXw33o+Lk8U9IXECLM+P4I+XJaw+PLZno5MtwNxwbMYnUoDak8HYjE+kANUYTz+RAnycOmq3AIsxGu8EmHQegC4EwOUAdEkQ3C2A7hoEVwegK4TAVYLoSmFwbwF0jyFwr0F0z2Fw/QB0DRFwHSF0LTGIuSeo20Szl/dhooifZk/gt+dD+HNueN95MEoBFu4ewdLxHJ4eBKzOnmw0S60R4P39YsP45rcR4fsLizzgzuXe0N7YzX57BDg14IX2zg4F9gjQ15MN7R0uHLBHAN0hYNQEqMGoCVCDUROgBrP6R0kpVowAn6mJEGLJ/Sydh0zZ2hDw+RVm5upsHJhQIH41BiY2R2amLRTgwfZByVVrjJdiJQhE979jc1KcsSQU6nmPn281OFlJ+exg3cxCR0+P+nw0jeFg3D7viXORxjdXIZfLKuBjJlOm4dQViEehmN/JKsgMmNEyDfy1qZqSUDZvclwyE2EK+NU/V12L9RvSjHEJtdDYbgAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
);
