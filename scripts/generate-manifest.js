#!/usr/bin/env node
'use strict';

const path = require('path');
const {writeManifest} = require('./lib/kb');

const files = writeManifest(path.join(__dirname, '..', 'src', 'knowledge'));
console.log(
  `Generated manifest with ${files.length} file${files.length !== 1 ? 's' : ''}: ${files.join(
    ', ',
  )}`,
);
