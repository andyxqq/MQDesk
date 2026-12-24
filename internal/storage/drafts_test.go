package storage

import "testing"

func TestDraftLiteralTopic(t *testing.T) {
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, literal := range []bool{true, false} {
		draft := Draft{ProfileID: "p", Topic: "a/${id}", LiteralTopic: literal, Format: "Text", UpdatedAt: 1}
		if err := s.SaveDraft(draft); err != nil {
			t.Fatal(err)
		}
		got, err := s.Drafts()
		if err != nil || len(got) != 1 || got[0] != draft {
			t.Fatalf("drafts = %+v, err = %v", got, err)
		}
	}
}
