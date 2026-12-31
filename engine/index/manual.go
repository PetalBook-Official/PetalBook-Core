package index

import "encoding/json"

// A manual order (sort=manual) lists the pages of Query.Order first, in that
// order, and the others after them by created, as the order of "created" has
// them. It is read in two parts, with a cursor that says which one it is in:
//
//  1. The pages of the order that match: at most MaxOrder ids, looked up by
//     the id index through json_each, in the position of the id in the
//     order. An id that is no page (or no match) is passed over.
//  2. The others, as a listing sorted by created that leaves the ids of the
//     order out: so everything the planner does for any listing holds for the
//     rest of the pages, however many there are.
//
// The cost of a page is that of a lookup of at most MaxOrder ids, and then of
// the created listing; it does not grow with the number of pages.

// manualOrder is q.Order without repeated ids, as the JSON array that
// json_each reads.
func manualOrder(order []string) (ids []string, text string, err error) {
	if len(order) > MaxOrder {
		return nil, "", invalid("A manual order holds at most %d pages.", MaxOrder)
	}
	seen := make(map[string]bool, len(order))
	for _, id := range order {
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	b, _ := json.Marshal(ids)
	return ids, string(b), nil
}

// notInOrder is the condition that leaves out the pages of the order.
func notInOrder(text string) cond {
	return cond{where: `p.id NOT IN (SELECT value FROM json_each(?))`, args: []any{text}}
}

func (x *Index) listManual(q Query, limit int, cur *cursor, conds []cond, match string, searching bool) (Result, error) {
	ids, text, err := manualOrder(q.Order)
	if err != nil {
		return Result{}, err
	}
	res := Result{Items: []Summary{}}
	rest := cur != nil && cur.G == 1
	if !rest && len(ids) > 0 {
		where, args := whereOf(conds)
		if searching {
			if where != "" {
				where += ` AND `
			}
			where += `p.rowid IN (SELECT rowid FROM fts WHERE fts MATCH ?)`
			args = append(args, match)
		}
		from := 0 // the position of the order the page starts at
		if cur != nil {
			from = cur.Off
		}
		query := `SELECT ` + selectCols(q.Props) + `, j.key FROM json_each(?) j JOIN pages p ON p.id = j.value WHERE j.key >= ?`
		qargs := []any{text, from}
		if where != "" {
			query += ` AND ` + where
			qargs = append(qargs, args...)
		}
		query += ` ORDER BY j.key LIMIT ?`
		qargs = append(qargs, limit+1)
		read := x.one
		if searching {
			read = x.search
		}
		err := read(func(db querier) error {
			rows, err := db.Query(query, qargs...)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var key int
				s, _, _, _, _, _, err := scanSummary(rows, q.Props, &key)
				if err != nil {
					return err
				}
				if len(res.Items) == limit {
					res.Next = cursor{Sort: SortManual, Off: key}.encode()
					break
				}
				res.Items = append(res.Items, s)
			}
			return rows.Err()
		})
		if err != nil {
			return Result{}, err
		}
		if res.Next != "" {
			return res, nil
		}
	}
	// The rest: by created, without the pages of the order. A page whose
	// ordered part is full asks for one more to know whether it has a rest.
	more := q
	more.Sort, more.Order, more.View, more.Cursor = "created", nil, "", ""
	if len(ids) > 0 {
		more.notIDs = text
	}
	if rest {
		c := *cur
		if c.R != 0 { // positioned; a G of 1 alone is the start of the rest
			c.Sort, c.G = "created", 0
			more.Cursor = c.encode()
		}
	}
	more.Limit = limit - len(res.Items)
	if more.Limit == 0 {
		more.Limit = 1
	}
	r, err := x.list(more)
	if err != nil {
		return Result{}, err
	}
	if limit-len(res.Items) == 0 {
		if len(r.Items) > 0 {
			res.Next = cursor{Sort: SortManual, G: 1}.encode()
		}
		return res, nil
	}
	res.Items = append(res.Items, r.Items...)
	if r.Next != "" {
		c, err := decodeCursor(r.Next)
		if err != nil {
			return Result{}, err
		}
		c.Sort, c.G = SortManual, 1
		res.Next = c.encode()
	}
	return res, nil
}
