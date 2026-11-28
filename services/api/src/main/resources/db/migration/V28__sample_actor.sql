-- Review C-34 (DEC-59): the example answer seeded into a sample project is the sample's, not the person's who
-- happened to create it. A system user that can't sign in (no credential, an `.invalid` address, a `system:`
-- subject no sign-in path produces) and is no member of any org; decisions name it "boqlet sample".
INSERT INTO users (id, auth_subject, email, name)
VALUES ('00000000-0000-4000-8000-00000000b001', 'system:sample', 'sample@boqlet.invalid', 'boqlet sample')
ON CONFLICT DO NOTHING;
