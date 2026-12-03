# Table changes

`../01_schema.sql` is the starting point. Every later change to the tables goes in a new numbered file here, for
example `001_add_visit_note.sql`, then `002_...`.

- **When it runs:** the service applies, at every start, the files this database hasn't had yet, in order of their
  numbers. That covers your own database, the team's shared one (in the `mazen` schema) and Neon alike.
- **Exactly once:** each file runs in one transaction together with its line in `schema_migrations`, so it is
  applied completely or not at all. A failing file stops the start-up, with the database as it was.
- **Rules:** never edit or rename a file once it has been applied anywhere; write a new one instead. Don't put
  `BEGIN` or `COMMIT` in a file (it already runs in a transaction). Don't qualify table names with a schema: the
  service sets it.
- **Tests:** they load `../01_schema.sql` and `../02_seed.sql`, then the service applies these files when it starts,
  so a change is tested like everywhere else.
