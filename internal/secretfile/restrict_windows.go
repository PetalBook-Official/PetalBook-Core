package secretfile

import (
	"errors"
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"
)

// restrict gives the file or folder an access control list that grants full
// control to the account running the program and to nobody else, and that does
// not inherit from the parent folder (which, under a shared drive, may grant
// more). A folder's list is inherited by what is made in it afterwards, but
// Write sets the list of each file itself as well, since a file moved in from
// elsewhere keeps the list it had.
// fileAllAccess is FILE_ALL_ACCESS: every right on a file or folder, given as
// specific rights. A generic right (GENERIC_ALL) on a folder's inheritable
// entry is split by Windows into two entries, one for the folder and one that
// only its children inherit; specific rights keep it one entry.
const fileAllAccess = 0x001F01FF

func restrict(path string, dir bool) error {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return fmt.Errorf("finding the account that runs the program: %w", err)
	}
	inherit := uint32(windows.NO_INHERITANCE)
	if dir {
		inherit = windows.SUB_CONTAINERS_AND_OBJECTS_INHERIT
	}
	acl, err := windows.ACLFromEntries([]windows.EXPLICIT_ACCESS{{
		AccessPermissions: fileAllAccess,
		AccessMode:        windows.SET_ACCESS,
		Inheritance:       inherit,
		Trustee: windows.TRUSTEE{
			TrusteeForm:  windows.TRUSTEE_IS_SID,
			TrusteeType:  windows.TRUSTEE_IS_USER,
			TrusteeValue: windows.TrusteeValueFromSID(user.User.Sid),
		},
	}}, nil)
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil)
}

// windowsChmodUnsupported: Chmod on Windows only sets the read-only bit and
// may report an error on some file systems; the list is the protection.
func windowsChmodUnsupported(error) bool { return true }

// protected reads the access list back: exactly one entry that allows access,
// the account that runs the program, and the list does not inherit.
func protected(path string) (bool, error) {
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return false, err
	}
	control, _, err := sd.Control()
	if err != nil {
		return false, err
	}
	if control&windows.SE_DACL_PROTECTED == 0 {
		return false, nil
	}
	dacl, _, err := sd.DACL()
	if err != nil {
		return false, err
	}
	if dacl == nil {
		return false, nil // a null list grants everyone access
	}
	if dacl.AceCount == 0 {
		return false, nil // an empty list grants nobody, the owner included
	}
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return false, errors.New("finding the account that runs the program")
	}
	// Every entry allows, and allows only this account (a folder may hold an
	// entry for itself and one its children inherit).
	for i := uint32(0); i < uint32(dacl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err := windows.GetAce(dacl, i, &ace); err != nil {
			return false, err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return false, nil
		}
		if !windows.EqualSid((*windows.SID)(unsafe.Pointer(&ace.SidStart)), user.User.Sid) {
			return false, nil
		}
	}
	return true, nil
}
