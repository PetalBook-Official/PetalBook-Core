//go:build race

package filestore

// raceDetector says the tests run under the race detector, where reading and
// writing YAML costs many times what it does otherwise.
const raceDetector = true
