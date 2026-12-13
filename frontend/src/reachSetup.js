import axios from 'axios';
import { installReach } from './reach.js';
import { t } from './lang.js';

// Every page gets the same message when Life Is can't be reached, and the same lock on buttons while a change is on its way (reach.js).
installReach({ axios, document, window, t });
