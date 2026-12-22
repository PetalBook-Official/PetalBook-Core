// Command unreliable runs the misbehaving server of client/unreliable in front
// of a PetalBook server, for the tests of the web app and of the apps:
//
//	go run ./scripts/unreliable -target http://127.0.0.1:8080 -listen 127.0.0.1:8081
//
// The faults are set with requests to /.unreliable (see the package). It is for
// tests only, and listens on a loopback address.
package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"

	"petalbook.app/core/client/unreliable"
)

func main() {
	target := flag.String("target", "http://127.0.0.1:8080", "the server behind it")
	listen := flag.String("listen", "127.0.0.1:0", "the loopback address to listen on")
	flag.Parse()
	host, _, err := net.SplitHostPort(*listen)
	if err != nil {
		log.Fatal(err)
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		log.Fatalf("%s is not a loopback address", *listen)
	}
	s, err := unreliable.New(*target)
	if err != nil {
		log.Fatal(err)
	}
	ln, err := net.Listen("tcp", *listen)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("http://%s\n", ln.Addr())
	log.Fatal(http.Serve(ln, s))
}
