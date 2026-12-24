//go:build race

package mdparse_test

// longSize is less with the race detector, which makes the parser about ten times slower.
const longSize = 64 << 10
