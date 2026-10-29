// The one text (or custom-content) button. Drop-in from the Off Grid component library:
// type="button" by default, a disabled or loading press never reaches onClick, and loading is
// announced through aria-busy. The panel does not load the library's own button stylesheet, so
// each caller's className is the look; the library owns the behaviour.
export { Button, type ButtonProps } from '@offgrid/operator-ui/operator/button'
