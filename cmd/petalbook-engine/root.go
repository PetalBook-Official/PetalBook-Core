package main

import (
	"fmt"

	"github.com/spf13/cobra"

	"petalbook.app/core/client/cmdenv"
	"petalbook.app/core/internal/thirdparty"
)

func newRoot() *cobra.Command {
	root := &cobra.Command{
		Use:           "petalbook-engine",
		Short:         "One local PetalBook space, served to the web app on this machine",
		Long:          "petalbook-engine serves one folder of Markdown pages, kept in a Git repository, to the web app on this machine. Nobody signs in. Its command account is for desktop apps: it keeps a signed-in account's spaces on this device.\n\nEvery flag can also be set with an environment variable: PETALBOOK_ plus the flag name in upper case with dashes as underscores (--state-dir is PETALBOOK_STATE_DIR).",
		SilenceUsage:  true,
		SilenceErrors: true,
		Version:       version,
		PersistentPreRunE: func(cmd *cobra.Command, _ []string) error {
			return cmdenv.ApplyEnv(cmd.Flags())
		},
	}
	root.SetVersionTemplate("petalbook-engine {{.Version}}\n")
	root.AddCommand(newServe(), newAccount(), newVersion(), newLicenses())
	return root
}

func newVersion() *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "Print the version",
		Args:  cobra.NoArgs,
		Run: func(cmd *cobra.Command, _ []string) {
			fmt.Fprintf(cmd.OutOrStdout(), "petalbook-engine %s\n", version)
		},
	}
}

func newLicenses() *cobra.Command {
	return &cobra.Command{
		Use:   "licenses",
		Short: "Print the licenses of the third-party software built in",
		Args:  cobra.NoArgs,
		Run: func(cmd *cobra.Command, _ []string) {
			fmt.Fprint(cmd.OutOrStdout(), thirdparty.Text)
		},
	}
}
