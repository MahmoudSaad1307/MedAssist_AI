-- Runs once, the first time the Docker volume is created.
-- A second database used only by the automated tests (it is wiped on every test run).
CREATE DATABASE medassist_test;
