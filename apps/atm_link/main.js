'use strict';
const mgu = require('./kit/mgu');
const controller = require('./controller');
mgu.run({ start(ctx) { controller.start(ctx); } });
