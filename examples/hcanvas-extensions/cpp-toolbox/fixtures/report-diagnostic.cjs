process.stderr.write("fixtures/broken.cpp:4:10: error: use of undeclared identifier 'missing_symbol'\n");
process.exitCode = 1;
