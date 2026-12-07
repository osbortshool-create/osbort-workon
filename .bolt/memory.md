# Project memory

## Product intent & audience

- School management system (students records: edit, deactivate/delete, filter by class, session, name search).
- Live production-style project; user actively works with schools — data safety and stability are critical.

## Brand personality & voice

- User values caution and reliability; communicate changes plainly and reassure about what was/wasn't touched.

## Visual design & UX direction

- Success feedback via pop-up alert (e.g., green "Student updated successfully") — keep alerts, avoid full page reloads.
- Filter state (class, session, name search, page number) must persist across edit/delete actions and navigation to the edit form; only manual "Clear" resets filters.
- Edit form has "Back to Students" and "Cancel" buttons that should return to the filtered view, not a reset list.
- Known acceptable behavior: if a student's class is changed during edit, the still-active class filter may hide them from the list.

## Decisions, constraints & rationale

- Avoid unnecessary page refreshes after update/delete; preserve filter/page context by carrying query params through edit/delete flows.
- Changes were scoped strictly to the students page and edit form flow; rest of project untouched.

## Open questions & assumptions

- Framework/routing details not yet recorded (implementation uses server routes + redirects with query params).
- Assume other list pages may need the same filter-persistence pattern later.