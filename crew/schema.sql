CREATE TABLE people (key TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('sender','helper')), sender TEXT);
CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, helper TEXT NOT NULL, title TEXT NOT NULL, log TEXT NOT NULL, status TEXT NOT NULL, agent TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX jobs_waiting ON jobs (helper, status, id);
