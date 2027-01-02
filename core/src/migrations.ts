/**
 * The database's shape, version by version.
 *
 * Each migration runs once, in order, inside a transaction, and the database remembers the last one it ran
 * (PRAGMA user_version). A shipped migration is never edited: a change is always a new one at the end.
 *
 * Migrations 1 and 2 are word for word the tables backend/migrations.py made. From 3 on, the database is this
 * program's alone: the Python one refuses a database newer than it knows.
 */
import { atomic, type Db } from './db.ts';

type Migration = { number: number; name: string; statements: string[] };

export const MIGRATIONS: Migration[] = [
  {
    number: 1,
    name: 'logins, sessions and settings',
    statements: [
      `CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT,
        method TEXT,
        ip TEXT,
        user_agent TEXT,
        device_hash TEXT
      )`,
      `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)`,
      `CREATE TABLE user_settings (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        value TEXT,
        PRIMARY KEY (user_id, key)
      )`,
      `CREATE TABLE login_throttle (
        key TEXT PRIMARY KEY,
        failures INTEGER NOT NULL,
        locked_until REAL NOT NULL DEFAULT 0,
        updated_at REAL NOT NULL
      )`,
    ],
  },
  {
    number: 2,
    name: 'the kitchen',
    statements: [
      `CREATE TABLE ingredients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        aisle TEXT,
        UNIQUE (owner_id, key)
      )`,
      `CREATE TABLE recipes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT,
        servings REAL CHECK(servings IS NULL OR servings > 0),
        prep_minutes INTEGER,
        cook_minutes INTEGER,
        source_url TEXT,
        original_text TEXT,
        notes TEXT,
        tags TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_recipes_owner ON recipes(owner_id, title)`,
      `CREATE TABLE recipe_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        part TEXT NOT NULL CHECK(part IN ('ingredients', 'steps')),
        is_heading INTEGER NOT NULL DEFAULT 0,
        text TEXT NOT NULL,
        quantity REAL,
        unit TEXT,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        sort_order INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_recipe_lines ON recipe_lines(recipe_id, part, sort_order)`,
      `CREATE TABLE pantry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        quantity REAL CHECK(quantity IS NULL OR quantity >= 0),
        unit TEXT,
        location TEXT,
        expires_on TEXT,
        low_at REAL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, ingredient_id)
      )`,
      `CREATE TABLE meal_plan (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        meal TEXT NOT NULL DEFAULT 'dinner' CHECK(meal IN ('breakfast', 'lunch', 'dinner', 'snack')),
        recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
        title TEXT,
        servings REAL CHECK(servings IS NULL OR servings > 0),
        cooked_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_meal_plan ON meal_plan(owner_id, day)`,
      `CREATE TABLE grocery (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        quantity REAL,
        unit TEXT,
        note TEXT,
        from_plan INTEGER NOT NULL DEFAULT 0 CHECK(from_plan IN (0, 1)),
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_grocery_owner ON grocery(owner_id, done)`,
    ],
  },
  {
    number: 3,
    name: 'things you keep, and the projects that use them',
    statements: [
      // A kind of thing ("Fabric", "Seeds"), made by the person, with the fields they chose for it.
      `CREATE TABLE kinds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        icon TEXT,
        unit TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, key)
      )`,
      `CREATE TABLE kind_fields (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('text', 'number', 'choice', 'yesno', 'date', 'link')),
        unit TEXT,
        choices TEXT,
        sort_order INTEGER NOT NULL,
        UNIQUE (kind_id, key)
      )`,
      // Where things are: a room, a shelf in it, a bin on the shelf.
      `CREATE TABLE places (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_places_owner ON places(owner_id, parent_id)`,
      `CREATE TABLE items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind_id INTEGER NOT NULL REFERENCES kinds(id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        quantity REAL CHECK(quantity IS NULL OR quantity >= 0),
        unit TEXT,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        low_at REAL,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_items_owner ON items(owner_id, kind_id)`,
      `CREATE TABLE item_values (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        field_id INTEGER NOT NULL REFERENCES kind_fields(id) ON DELETE CASCADE,
        value TEXT NOT NULL,
        PRIMARY KEY (item_id, field_id)
      )`,
      // Something being made or done, from an idea to finished.
      `CREATE TABLE projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        activity TEXT,
        status TEXT NOT NULL DEFAULT 'idea' CHECK(status IN ('idea', 'planned', 'active', 'paused', 'done', 'dropped')),
        notes TEXT,
        due_on TEXT,
        started_on TEXT,
        finished_on TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_projects_owner ON projects(owner_id, status)`,
      // What a project uses. With an amount, that much is set aside for it; without, it's only referred to
      // (a pattern, a tool). The label keeps the thing's name if the thing itself is later removed.
      `CREATE TABLE project_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        quantity REAL CHECK(quantity IS NULL OR quantity > 0),
        unit TEXT,
        used_on TEXT,
        note TEXT,
        sort_order INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_project_items ON project_items(project_id, sort_order)`,
      `CREATE INDEX idx_project_items_item ON project_items(item_id)`,
      // Time spent on a project: a day, and how long. The calendar will show these.
      `CREATE TABLE project_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        minutes INTEGER CHECK(minutes IS NULL OR minutes >= 0),
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_project_sessions ON project_sessions(project_id, day)`,
    ],
  },
  {
    number: 4,
    name: 'the calendar',
    statements: [
      // Something on a day (or over several), with a time if it has one. Meals, project sessions and the rest
      // are shown on the calendar from where they already live; only what is typed in here is kept here.
      `CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        day TEXT NOT NULL,
        end_day TEXT,
        time TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_events_owner ON events(owner_id, day)`,
    ],
  },
  {
    number: 5,
    name: 'films, shows, music, books and games',
    statements: [
      // A title: the film, the album, the book. What you own of it is its copies.
      `CREATE TABLE media (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK(type IN ('film', 'show', 'music', 'book', 'game', 'other')),
        title TEXT NOT NULL,
        creator TEXT,
        year INTEGER,
        summary TEXT,
        genres TEXT,
        minutes INTEGER,
        cover TEXT,
        wanted INTEGER NOT NULL DEFAULT 0 CHECK(wanted IN (0, 1)),
        ids TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_media_owner ON media(owner_id, type, title)`,
      // One copy: the VHS on the shelf, the Blu-ray in the bin, the file on the media server. `source` and
      // `source_id` say which media server a copy was brought in from, so it can be kept in step.
      `CREATE TABLE media_copies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        format TEXT NOT NULL,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        barcode TEXT,
        lent_to TEXT,
        lent_on TEXT,
        note TEXT,
        source TEXT,
        source_id TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_media_copies ON media_copies(media_id)`,
      `CREATE INDEX idx_media_copies_source ON media_copies(source, source_id)`,
      // A day it was watched, read, listened to or played, and the project session it kept company, if any.
      `CREATE TABLE media_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        note TEXT,
        session_id INTEGER REFERENCES project_sessions(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_media_log ON media_log(media_id, day)`,
      `CREATE INDEX idx_media_log_session ON media_log(session_id)`,
    ],
  },
  {
    number: 6,
    name: 'media servers, and covers kept here',
    statements: [
      // A Jellyfin or Emby server to bring the library in from. The key is stored locked (see the server's vault).
      `CREATE TABLE media_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('jellyfin', 'emby')),
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        secret TEXT,
        every_hours INTEGER NOT NULL DEFAULT 0,
        last_sync_at TEXT,
        last_ok INTEGER,
        last_message TEXT,
        created_at TEXT NOT NULL
      )`,
      // Which server a copy came from. When the server is removed, its copies stay as ordinary copies.
      `ALTER TABLE media_copies ADD COLUMN connection_id INTEGER REFERENCES media_sources(id) ON DELETE SET NULL`,
      `CREATE INDEX idx_media_copies_connection ON media_copies(connection_id, source_id)`,
      // A title's cover, kept here so the pages never fetch a picture from anywhere else.
      `CREATE TABLE media_covers (
        media_id INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL
      )`,
    ],
  },
  {
    number: 7,
    name: 'what a recipe is cooked in',
    statements: [
      // The pans, dishes and tools a recipe needs, and how many. Each is one of the person's things, or just a
      // name for something they haven't catalogued. The label keeps the name if the thing is later removed.
      `CREATE TABLE recipe_equipment (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
        note TEXT,
        sort_order INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_recipe_equipment ON recipe_equipment(recipe_id, sort_order)`,
    ],
  },
  {
    number: 8,
    name: 'dates that come round every year',
    statements: [
      // A birthday or an anniversary: kept once, on its first day, and shown on that day every year after.
      `ALTER TABLE events ADD COLUMN yearly INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 9,
    name: 'email accounts',
    statements: [
      // Only the account is kept: where its servers are, and its password, locked (see mail.ts). No message is.
      `CREATE TABLE mail_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        address TEXT NOT NULL,
        name TEXT,
        username TEXT NOT NULL,
        password TEXT NOT NULL,
        imap_host TEXT NOT NULL,
        imap_port INTEGER NOT NULL,
        smtp_host TEXT NOT NULL,
        smtp_port INTEGER NOT NULL,
        local INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_mail_accounts ON mail_accounts(owner_id)`,
    ],
  },
  {
    number: 10,
    name: 'a code for each place, for its sticker',
    statements: [
      // What a place's printed sticker carries. Random, so one sticker says nothing about another; given the
      // first time stickers are asked for.
      `ALTER TABLE places ADD COLUMN code TEXT`,
      `CREATE UNIQUE INDEX idx_places_code ON places(code) WHERE code IS NOT NULL`,
    ],
  },
  {
    number: 11,
    name: 'plans, and the memories they become',
    statements: [
      `CREATE TABLE plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        start_day TEXT NOT NULL,
        end_day TEXT NOT NULL,
        note TEXT,
        story TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_plans_owner ON plans(owner_id, start_day)`,
      // What belongs to a plan. A task is its own words; the rest point at a recipe, a thing, a title or a
      // project by id (ref_id), and keep its name (label) in case it's later removed.
      `CREATE TABLE plan_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('task', 'recipe', 'thing', 'media', 'project')),
        ref_id INTEGER,
        label TEXT NOT NULL,
        quantity REAL CHECK(quantity IS NULL OR quantity > 0),
        note TEXT,
        done INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_plan_items ON plan_items(plan_id, sort_order)`,
      // A photo kept here (its bytes), or one only linked from a photo library (which one: asset_id).
      `CREATE TABLE plan_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK(source IN ('kept', 'immich')),
        asset_id TEXT,
        type TEXT,
        bytes BLOB,
        caption TEXT,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_plan_photos ON plan_photos(plan_id, sort_order)`,
    ],
  },
  {
    number: 12,
    name: "a plan's food on the week's meals",
    statements: [
      // A recipe on a plan may also be a meal on the week (meal_plan), so the grocery list and the pans it
      // needs follow. This is which meal. Removing the meal from the week only forgets the link.
      `ALTER TABLE plan_items ADD COLUMN meal_plan_id INTEGER REFERENCES meal_plan(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 13,
    name: 'what things cost, and coupons',
    statements: [
      // A price paid for a line of the grocery list, in whole cents. While the line is on the list the price
      // is tied to it (grocery_id); once the list is cleared it stays as that ingredient's history. A price
      // marked assumed is last time's standing in, and is never treated as history.
      `CREATE TABLE prices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        grocery_id INTEGER REFERENCES grocery(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents >= 0),
        quantity REAL,
        unit TEXT,
        store TEXT,
        day TEXT NOT NULL,
        assumed INTEGER NOT NULL DEFAULT 0 CHECK(assumed IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_prices_owner ON prices(owner_id, ingredient_id, day)`,
      `CREATE INDEX idx_prices_grocery ON prices(grocery_id)`,
      // Money or a percentage off: for one ingredient, or (ingredient_id empty) for the whole shop.
      `CREATE TABLE coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        cents_off INTEGER CHECK(cents_off IS NULL OR cents_off > 0),
        percent_off REAL CHECK(percent_off IS NULL OR (percent_off > 0 AND percent_off <= 100)),
        store TEXT,
        code TEXT,
        expires_on TEXT,
        used_on TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_coupons_owner ON coupons(owner_id, used_on)`,
    ],
  },
  {
    number: 14,
    name: 'barcodes for groceries',
    statements: [
      // Which ingredient a product's barcode is: taught once, by scanning it and saying what it is. Several
      // products (brands, sizes) can be the same ingredient. The label is the product's own name, if known.
      `CREATE TABLE ingredient_barcodes (
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        barcode TEXT NOT NULL,
        ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        label TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, barcode)
      )`,
      // The product a price was paid for, when it was scanned.
      `ALTER TABLE prices ADD COLUMN barcode TEXT`,
    ],
  },
  {
    number: 15,
    name: 'shops, and the sizes things come in',
    statements: [
      // The shops a person uses, to choose from. Prices and coupons keep the shop's name as it was.
      `CREATE TABLE stores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX idx_stores_name ON stores(owner_id, name COLLATE NOCASE)`,
      // Shops already named on a price become the start of the list.
      `INSERT OR IGNORE INTO stores (owner_id, name, created_at)
       SELECT owner_id, TRIM(store), MIN(created_at) FROM prices WHERE store IS NOT NULL AND TRIM(store) != '' GROUP BY owner_id, TRIM(store) COLLATE NOCASE`,
      // The size on a product's packet ("30 oz"), learned with its barcode.
      `ALTER TABLE ingredient_barcodes ADD COLUMN size_quantity REAL`,
      `ALTER TABLE ingredient_barcodes ADD COLUMN size_unit TEXT`,
    ],
  },
  {
    number: 16,
    name: 'where each thing is usually bought, and in what size',
    statements: [
      // A person's habits for an ingredient: the shop they get it at, and the size they get ("30 oz").
      `ALTER TABLE ingredients ADD COLUMN usual_store TEXT`,
      `ALTER TABLE ingredients ADD COLUMN usual_size_quantity REAL`,
      `ALTER TABLE ingredients ADD COLUMN usual_size_unit TEXT`,
    ],
  },
  {
    number: 17,
    name: 'a link the calendar on your phone can follow',
    statements: [
      // One link each: the random part of its address, and which kinds of thing it carries (a JSON list).
      `CREATE TABLE calendar_feeds (
        owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        kinds TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read_at TEXT
      )`,
    ],
  },
  {
    number: 18,
    name: 'other calendars, followed by their link',
    statements: [
      // A calendar somewhere else. Its link is the key to it, so it is kept locked. `show` is how much of it
      // Life Is keeps: 'busy' (the times only) or 'titles'. `zone` is the time zone its times are shown in.
      `CREATE TABLE followed_calendars (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        show TEXT NOT NULL DEFAULT 'busy' CHECK(show IN ('busy', 'titles')),
        zone TEXT NOT NULL DEFAULT 'UTC',
        fetched_at TEXT,
        problem TEXT,
        created_at TEXT NOT NULL
      )`,
      // What was last read from it, replaced whole each time. A 'busy' calendar's rows never have a title.
      `CREATE TABLE followed_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        calendar_id INTEGER NOT NULL REFERENCES followed_calendars(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        end_day TEXT,
        time TEXT,
        end_time TEXT,
        title TEXT
      )`,
      `CREATE INDEX idx_followed_events ON followed_events(calendar_id, day)`,
    ],
  },
  {
    // What a project is planned to cost and what it did cost, line by line. Money is whole cents.
    number: 19,
    name: 'what a project costs',
    statements: [
      `CREATE TABLE project_costs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        planned_cents INTEGER CHECK(planned_cents IS NULL OR planned_cents >= 0),
        actual_cents INTEGER CHECK(actual_cents IS NULL OR actual_cents >= 0),
        paid_on TEXT,
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_project_costs ON project_costs(project_id, sort_order)`,
    ],
  },
  {
    // Life is spending: an amount for each category each month, what was spent, and who a category is
    // shared with. Nobody but its owner sees a category unless it is shared with them by name.
    number: 20,
    name: 'spending: categories, what was spent, who sees it',
    statements: [
      `CREATE TABLE money_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        monthly_cents INTEGER NOT NULL DEFAULT 0 CHECK(monthly_cents >= 0),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_categories ON money_categories(owner_id, sort_order)`,
      `CREATE TABLE money_shares (
        category_id INTEGER NOT NULL REFERENCES money_categories(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (category_id, user_id)
      )`,
      `CREATE TABLE money_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category_id INTEGER REFERENCES money_categories(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents >= 0),
        day TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_entries ON money_entries(category_id, day)`,
      `CREATE INDEX idx_money_entries_owner ON money_entries(owner_id, day)`,
    ],
  },
  {
    // A whole home inventoried: each thing can carry a Life Is sticker, the barcode printed on its box, and a
    // photo; it can belong to activities (Sewing, Camping); and it keeps a history of where it has been and
    // what it was used for. A book or film's copy keeps the same history.
    number: 21,
    name: 'stickers, barcodes, photos, activities and a history for each thing',
    statements: [
      `ALTER TABLE items ADD COLUMN code TEXT`,
      `CREATE UNIQUE INDEX idx_items_code ON items(code) WHERE code IS NOT NULL`,
      `ALTER TABLE items ADD COLUMN barcode TEXT`,
      `CREATE INDEX idx_items_barcode ON items(owner_id, barcode)`,
      `CREATE TABLE item_photos (
        item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL
      )`,
      `CREATE TABLE item_activities (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        activity TEXT NOT NULL,
        key TEXT NOT NULL,
        PRIMARY KEY (item_id, key)
      )`,
      // Where a place is written as it was then ("Leo's room › Shelf"), so the history still reads right after a
      // place is renamed or removed. The same for a project's name.
      `CREATE TABLE item_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
        copy_id INTEGER REFERENCES media_copies(id) ON DELETE CASCADE,
        what TEXT NOT NULL CHECK(what IN ('added', 'moved', 'used')),
        from_place TEXT,
        to_place TEXT,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        project TEXT,
        activity TEXT,
        day TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        CHECK ((item_id IS NULL) != (copy_id IS NULL))
      )`,
      `CREATE INDEX idx_item_history_item ON item_history(item_id, id)`,
      `CREATE INDEX idx_item_history_copy ON item_history(copy_id, id)`,
    ],
  },
  {
    // Upkeep: jobs that come round again (the furnace filter every three months, the oil every 5,000 miles),
    // with the tools they need and the supplies they use up, the thing they're for, who usually does them, and
    // each time they were done. A reading (an odometer, an hour meter) is kept on the thing it's read from, so
    // every job for that thing knows it.
    number: 22,
    name: 'upkeep: jobs that come round again, their tools and supplies, and each time they were done',
    statements: [
      `CREATE TABLE upkeep_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        activity TEXT,
        item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        every_n INTEGER CHECK(every_n IS NULL OR every_n > 0),
        every_unit TEXT CHECK(every_unit IS NULL OR every_unit IN ('day', 'week', 'month', 'year')),
        every_reading REAL CHECK(every_reading IS NULL OR every_reading > 0),
        reading_unit TEXT,
        first_due TEXT,
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        steps TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_upkeep_jobs_owner ON upkeep_jobs(owner_id)`,
      `CREATE INDEX idx_upkeep_jobs_assigned ON upkeep_jobs(assigned_to)`,
      `CREATE TABLE upkeep_tools (
        job_id INTEGER NOT NULL REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL,
        PRIMARY KEY (job_id, item_id)
      )`,
      `CREATE TABLE upkeep_supplies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity REAL CHECK(quantity IS NULL OR quantity > 0),
        unit TEXT,
        sort_order INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_upkeep_supplies ON upkeep_supplies(job_id, sort_order)`,
      `CREATE TABLE upkeep_done (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reading REAL,
        minutes INTEGER CHECK(minutes IS NULL OR minutes >= 0),
        cost_cents INTEGER CHECK(cost_cents IS NULL OR cost_cents >= 0),
        money_entry_id INTEGER REFERENCES money_entries(id) ON DELETE SET NULL,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_upkeep_done ON upkeep_done(job_id, day)`,
      // An odometer or hour meter read on a day: on the thing it's read from, or on a job that's for no thing.
      `CREATE TABLE readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
        job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        value REAL NOT NULL,
        day TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_readings_item ON readings(item_id, day)`,
      `CREATE INDEX idx_readings_job ON readings(job_id, day)`,
      // A tool's history can say which upkeep job it was used for.
      `ALTER TABLE item_history ADD COLUMN job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL`,
      `ALTER TABLE item_history ADD COLUMN job TEXT`,
    ],
  },
  {
    // Browsers that asked to be sent reminders: where to send each (the browser maker's push address) and the
    // keys that lock the message so only that browser can read it.
    number: 23,
    name: 'browsers that get reminders',
    statements: [
      `CREATE TABLE push_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        label TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_push_subscriptions_user ON push_subscriptions(user_id)`,
    ],
  },
  {
    // Home records: what a thing cost and where it came from, the numbers that identify it, how long its
    // warranty runs and what it's worth now; and its papers (a receipt, the manual), kept here as files.
    number: 24,
    name: 'home records: what things cost, their serial numbers, warranties and papers',
    statements: [
      `ALTER TABLE items ADD COLUMN bought_on TEXT`,
      `ALTER TABLE items ADD COLUMN bought_at TEXT`,
      `ALTER TABLE items ADD COLUMN price_cents INTEGER CHECK(price_cents IS NULL OR price_cents >= 0)`,
      `ALTER TABLE items ADD COLUMN value_cents INTEGER CHECK(value_cents IS NULL OR value_cents >= 0)`,
      `ALTER TABLE items ADD COLUMN serial TEXT`,
      `ALTER TABLE items ADD COLUMN model TEXT`,
      `ALTER TABLE items ADD COLUMN warranty_until TEXT`,
      `CREATE TABLE item_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('receipt', 'manual', 'warranty', 'other')),
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_item_documents ON item_documents(item_id)`,
    ],
  },
  {
    // Upkeep grows to the rest of what comes round in a household: bills and renewals, which stay on their
    // date and have an amount, and chores, which carry points for whoever does them.
    number: 25,
    name: 'bills, renewals and chores, beside upkeep jobs',
    statements: [
      `ALTER TABLE upkeep_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'job' CHECK(kind IN ('job', 'bill', 'renewal', 'chore'))`,
      `ALTER TABLE upkeep_jobs ADD COLUMN amount_cents INTEGER CHECK(amount_cents IS NULL OR amount_cents >= 0)`,
      `ALTER TABLE upkeep_jobs ADD COLUMN points INTEGER CHECK(points IS NULL OR points >= 0)`,
      `ALTER TABLE upkeep_jobs ADD COLUMN autopay INTEGER NOT NULL DEFAULT 0 CHECK(autopay IN (0, 1))`,
      `ALTER TABLE upkeep_done ADD COLUMN points INTEGER`,
    ],
  },
  {
    // Pets: who they are and who looks after them (the vet, the microchip), a photo, how their weight goes,
    // and their care, which is upkeep that belongs to a pet.
    number: 26,
    name: 'pets, and the care that belongs to each',
    statements: [
      `CREATE TABLE pets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        species TEXT,
        breed TEXT,
        born_on TEXT,
        microchip TEXT,
        vet_name TEXT,
        vet_phone TEXT,
        food TEXT,
        note TEXT,
        photo_type TEXT,
        photo BLOB,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_pets_owner ON pets(owner_id)`,
      `CREATE TABLE pet_weights (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        value REAL NOT NULL CHECK(value > 0),
        unit TEXT NOT NULL
      )`,
      `CREATE INDEX idx_pet_weights ON pet_weights(pet_id, day)`,
      `ALTER TABLE upkeep_jobs ADD COLUMN pet_id INTEGER REFERENCES pets(id) ON DELETE CASCADE`,
    ],
  },
  {
    // The house manual: what someone else needs to know to look after the home, and a link to share it by
    // that needs no sign-in and stops working on a chosen day.
    number: 27,
    name: 'the house manual, and a link to share it by',
    statements: [
      `CREATE TABLE manual_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        section TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        phone TEXT,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        private INTEGER NOT NULL DEFAULT 0 CHECK(private IN (0, 1)),
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_manual_entries ON manual_entries(owner_id, sort_order)`,
      `CREATE TABLE manual_shares (
        owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        expires_on TEXT,
        pets INTEGER NOT NULL DEFAULT 1 CHECK(pets IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // Moving and packing: a place can be a box, which says how far along it is and which room it's going to.
    number: 28,
    name: 'boxes, for moving and packing',
    statements: [
      `ALTER TABLE places ADD COLUMN box_state TEXT CHECK(box_state IS NULL OR box_state IN ('packing', 'packed', 'moved', 'unpacked'))`,
      `ALTER TABLE places ADD COLUMN box_destination TEXT`,
    ],
  },
  {
    // People in the household who have no sign-in of their own (children, mostly): they can be given chores
    // and collect the points for doing them.
    number: 29,
    name: 'people in the household without a sign-in, for chores',
    statements: [
      `CREATE TABLE household_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_household_members ON household_members(owner_id)`,
      `ALTER TABLE upkeep_jobs ADD COLUMN assigned_member INTEGER REFERENCES household_members(id) ON DELETE SET NULL`,
      // Their name is kept beside who they were, so a week's points still read right after someone is removed.
      `ALTER TABLE upkeep_done ADD COLUMN done_member INTEGER REFERENCES household_members(id) ON DELETE SET NULL`,
      `ALTER TABLE upkeep_done ADD COLUMN done_name TEXT`,
    ],
  },
  {
    // Cataloguing books kept elsewhere: a link on a copy that opens it where it lives (Kindle, Apple Books, a
    // server of your own), and book servers to bring a library in from (Audiobookshelf, Calibre-Web, Kavita,
    // or any OPDS catalogue). How each signs in differs, so the sign-in is stored locked, as one piece.
    number: 30,
    name: 'a link on each copy, and book servers to bring a library in from',
    statements: [
      `ALTER TABLE media_copies ADD COLUMN link TEXT`,
      `CREATE TABLE library_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        secret TEXT,
        every_hours INTEGER NOT NULL DEFAULT 0,
        last_sync_at TEXT,
        last_ok INTEGER,
        last_message TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_library_sources ON library_sources(owner_id)`,
      `ALTER TABLE media_copies ADD COLUMN library_source_id INTEGER REFERENCES library_sources(id) ON DELETE SET NULL`,
      `CREATE INDEX idx_media_copies_library ON media_copies(library_source_id, source_id)`,
    ],
  },
  {
    // American spellings for the ready-made kinds: Colour, Fibre, Colourway, Colour name and Colour code lose
    // the u (and the i), and Aluminium becomes Aluminum. Only fields named exactly that are renamed, and not
    // where the same kind already has a field with the new name. The choice is renamed as a whole entry in the
    // list of choices, and in what was chosen, so a word that merely contains it is left alone.
    number: 31,
    name: 'American spellings for the ready-made kinds',
    statements: [
      `UPDATE item_values SET value = 'Aluminum'
        WHERE value = 'Aluminium' AND field_id IN (SELECT id FROM kind_fields WHERE type = 'choice')`,
      `UPDATE kind_fields SET choices = REPLACE(choices, '"Aluminium"', '"Aluminum"')
        WHERE type = 'choice' AND choices LIKE '%"Aluminium"%'
          AND NOT (choices LIKE '%"Aluminum"%')`,
      ...[['Colour', 'Color'], ['Fibre', 'Fiber'], ['Colourway', 'Colorway'], ['Colour name', 'Color name'], ['Colour code', 'Color code']].map(
        ([from, to]) => `UPDATE kind_fields SET name = '${to}'
          WHERE name = '${from}'
            AND NOT EXISTS (SELECT 1 FROM kind_fields other WHERE other.kind_id = kind_fields.kind_id AND other.name = '${to}')`,
      ),
    ],
  },
  {
    // Recall alerts for cars: the recalls NHTSA lists for a car's make, model and year, each kept once per car
    // (so one the person has dismissed stays dismissed), and what the last check of each car found.
    number: 32,
    name: 'Recall alerts for cars',
    statements: [
      `CREATE TABLE vehicle_recalls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        campaign TEXT NOT NULL,
        component TEXT,
        summary TEXT,
        consequence TEXT,
        remedy TEXT,
        park_it INTEGER NOT NULL DEFAULT 0,
        park_outside INTEGER NOT NULL DEFAULT 0,
        over_the_air INTEGER NOT NULL DEFAULT 0,
        reported_on TEXT,
        looked_up TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        dismissed_at TEXT,
        UNIQUE (owner_id, item_id, campaign)
      )`,
      `CREATE INDEX idx_vehicle_recalls_item ON vehicle_recalls(item_id)`,
      `CREATE TABLE recall_checks (
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        looked_up TEXT NOT NULL,
        checked_at TEXT NOT NULL,
        result TEXT NOT NULL CHECK(result IN ('ok', 'not_listed', 'failed')),
        message TEXT,
        PRIMARY KEY (owner_id, item_id)
      )`,
    ],
  },
  {
    // Three small things. A copy of a book or album can say how many discs or tapes it is. A kind of thing
    // can name the activity its things are for ("Car & mechanics"), so new things of that kind show up as gear
    // for projects of that kind without being tagged one by one. And licenses and permits get a place of their
    // own: whose it is, its number, who gave it, and when it runs out. A license can be tied to the renewal
    // in upkeep that reminds you of it; if that renewal is removed, the license stays.
    number: 33,
    name: 'how many discs a copy is, the activity a kind is for, and licenses',
    statements: [
      `ALTER TABLE media_copies ADD COLUMN pieces INTEGER`,
      `ALTER TABLE kinds ADD COLUMN activity TEXT`,
      `CREATE TABLE licenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT,
        holder TEXT,
        number TEXT,
        issuer TEXT,
        issued_on TEXT,
        expires_on TEXT,
        note TEXT,
        job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_licenses_owner ON licenses(owner_id, expires_on)`,
    ],
  },
  {
    // A second step at sign-in. Two-step sign-in with an authenticator app: the app's secret is kept locked
    // (never in the clear), with the last 30-second step accepted so a code works once. Recovery codes are kept
    // only as hashes. Passkeys keep each one's public key, never anything that could sign. A challenge is a
    // short-lived, single-use random value (a sign-in waiting for its code, or a passkey waiting for the device).
    number: 34,
    name: 'two-step sign-in, recovery codes and passkeys',
    statements: [
      `CREATE TABLE user_security (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        totp_secret TEXT,
        totp_last_step INTEGER NOT NULL DEFAULT 0,
        webauthn_handle TEXT,
        notice TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_recovery_codes_user ON recovery_codes(user_id)`,
      `CREATE TABLE passkeys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL UNIQUE,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports TEXT,
        backed_up INTEGER NOT NULL DEFAULT 0,
        multi_device INTEGER NOT NULL DEFAULT 0,
        rp_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        flagged_at TEXT
      )`,
      `CREATE INDEX idx_passkeys_user ON passkeys(user_id)`,
      `CREATE TABLE auth_challenges (
        token_hash TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        data TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // A recipe can keep one picture, the way a thing keeps a photo: its type, its bytes, and when it was added.
    number: 35,
    name: 'a picture for a recipe',
    statements: [
      `CREATE TABLE recipe_photos (
        recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL,
        added_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // What a copy of a film, record or book cost and what it is worth now, typed by the person (never looked up), in cents.
    number: 36,
    name: 'what a copy cost and is worth',
    statements: [
      `ALTER TABLE media_copies ADD COLUMN cost_cents INTEGER`,
      `ALTER TABLE media_copies ADD COLUMN bought_on TEXT`,
      `ALTER TABLE media_copies ADD COLUMN value_cents INTEGER`,
      `ALTER TABLE media_copies ADD COLUMN valued_on TEXT`,
    ],
  },
  {
    // A bed size: "Cot" becomes "Crib", the American word, on the list of sizes and in what was chosen.
    // Only choice fields are changed, and a list that already has "Crib" is left as it is.
    number: 37,
    name: 'Crib, not cot, for bed sizes',
    statements: [
      `UPDATE item_values SET value = 'Crib'
        WHERE value = 'Cot' AND field_id IN (SELECT id FROM kind_fields WHERE type = 'choice')`,
      `UPDATE kind_fields SET choices = REPLACE(choices, '"Cot"', '"Crib"')
        WHERE type = 'choice' AND choices LIKE '%"Cot"%'
          AND NOT (choices LIKE '%"Crib"%')`,
    ],
  },
  {
    // "Knitting & crochet" becomes "Yarn crafts" (it takes in macrame too). Kinds, things, projects and upkeep
    // that said the old name say the new one, so old things still show as gear on yarn projects. A thing that
    // already had both keeps one. The history is left as it was written.
    number: 38,
    name: 'Yarn crafts, not Knitting & crochet',
    statements: [
      `UPDATE kinds SET activity = 'Yarn crafts' WHERE activity = 'Knitting & crochet' COLLATE NOCASE`,
      `UPDATE OR IGNORE item_activities SET activity = 'Yarn crafts', key = 'yarn crafts' WHERE key = 'knitting & crochet'`,
      `DELETE FROM item_activities WHERE key = 'knitting & crochet'`,
      `UPDATE projects SET activity = 'Yarn crafts' WHERE activity = 'Knitting & crochet' COLLATE NOCASE`,
      `UPDATE upkeep_jobs SET activity = 'Yarn crafts' WHERE activity = 'Knitting & crochet' COLLATE NOCASE`,
    ],
  },
  {
    // Tags: one list for the household, nesting like Kitchen > Appliances, put on things, recipes, projects, plans,
    // spending, titles, pets, upkeep jobs and calendar dates. A link names the kind of thing and its id; there is no
    // foreign key to the thing (the kinds live in many tables), so the code takes a thing's links away when it is
    // removed and every read joins the thing, so a stray link never shows. Recipe tags were a comma list of words:
    // each distinct word becomes one top-level tag for its owner, linked to the recipes that had it. The old
    // recipes.tags column is left where it is and no longer read.
    number: 39,
    name: 'tags',
    statements: [
      `CREATE TABLE tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        parent_id INTEGER REFERENCES tags(id),
        created_at TEXT NOT NULL
      )`,
      // NULL parents are never equal in a unique index, so top-level tags are keyed under 0.
      `CREATE UNIQUE INDEX idx_tags_key ON tags(owner_id, COALESCE(parent_id, 0), key)`,
      `CREATE INDEX idx_tags_parent ON tags(parent_id)`,
      `CREATE TABLE tag_links (
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        PRIMARY KEY (tag_id, kind, target_id)
      )`,
      `CREATE INDEX idx_tag_links_target ON tag_links(kind, target_id)`,
      `INSERT INTO tags (owner_id, name, key, parent_id, created_at)
        WITH RECURSIVE split(owner_id, word, rest) AS (
          SELECT owner_id, '', tags || ',' FROM recipes WHERE tags IS NOT NULL AND tags <> ''
          UNION ALL
          SELECT owner_id, TRIM(SUBSTR(rest, 1, INSTR(rest, ',') - 1)), SUBSTR(rest, INSTR(rest, ',') + 1) FROM split WHERE rest <> ''
        )
        SELECT owner_id, SUBSTR(MIN(word), 1, 40), LOWER(SUBSTR(MIN(word), 1, 40)), NULL, strftime('%Y-%m-%dT%H:%M:%S', 'now') || '+00:00'
        FROM split WHERE word <> '' GROUP BY owner_id, LOWER(SUBSTR(word, 1, 40))`,
      `INSERT OR IGNORE INTO tag_links (tag_id, kind, target_id)
        WITH RECURSIVE split(recipe_id, owner_id, word, rest) AS (
          SELECT id, owner_id, '', tags || ',' FROM recipes WHERE tags IS NOT NULL AND tags <> ''
          UNION ALL
          SELECT recipe_id, owner_id, TRIM(SUBSTR(rest, 1, INSTR(rest, ',') - 1)), SUBSTR(rest, INSTR(rest, ',') + 1) FROM split WHERE rest <> ''
        )
        SELECT t.id, 'recipe', s.recipe_id FROM split s
        JOIN tags t ON t.owner_id = s.owner_id AND t.parent_id IS NULL AND t.key = LOWER(SUBSTR(s.word, 1, 40))
        WHERE s.word <> ''`,
    ],
  },
  {
    // Life is budgeted: what comes in (with how often), savings goals, and the money put toward each. Bills are not
    // here: they stay upkeep jobs of kind 'bill'. Each row is its owner's alone.
    number: 40,
    name: 'budget: income, savings goals and what was put toward them',
    statements: [
      `CREATE TABLE money_income (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents >= 0),
        every TEXT NOT NULL CHECK(every IN ('weekly', 'biweekly', 'twice_monthly', 'monthly', 'yearly', 'once')),
        start_day TEXT,
        end_day TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_income ON money_income(owner_id)`,
      `CREATE TABLE money_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        target_cents INTEGER NOT NULL CHECK(target_cents > 0),
        by_day TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_goals ON money_goals(owner_id)`,
      `CREATE TABLE money_goal_saved (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES money_goals(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents <> 0),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_goal_saved ON money_goal_saved(goal_id, day)`,
    ],
  },
  {
    // Reading bank accounts through SimpleFIN, read-only. One connection per person, with its access address kept
    // sealed (never readable by a page). The accounts it lists are kept so the person can choose which to bring
    // in, and into which category. An entry brought in remembers its SimpleFIN account and transaction, so the
    // same transaction is never brought in twice.
    number: 41,
    name: 'reading bank accounts through SimpleFIN',
    statements: [
      `CREATE TABLE simplefin_connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        access TEXT NOT NULL,
        host TEXT NOT NULL,
        connected_at TEXT NOT NULL,
        last_read_at TEXT
      )`,
      `CREATE TABLE simplefin_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        connection_id INTEGER NOT NULL REFERENCES simplefin_connections(id) ON DELETE CASCADE,
        account_id TEXT NOT NULL,
        name TEXT NOT NULL,
        org TEXT,
        currency TEXT,
        balance_cents INTEGER,
        chosen INTEGER NOT NULL DEFAULT 0 CHECK(chosen IN (0, 1)),
        category_id INTEGER REFERENCES money_categories(id) ON DELETE SET NULL,
        UNIQUE(connection_id, account_id)
      )`,
      `ALTER TABLE money_entries ADD COLUMN bank_account TEXT`,
      `ALTER TABLE money_entries ADD COLUMN bank_txn TEXT`,
      `CREATE UNIQUE INDEX idx_money_entries_bank ON money_entries(owner_id, bank_account, bank_txn)`,
    ],
  },
  {
    // Prep reminders: steps worked out from when a meal is eaten ("thaw the chicken the night before"). A step
    // belongs to a recipe (so it applies every time the recipe is planned) or to one planned meal (a one-off).
    // A meal may have its own time to eat. prep_sent remembers which reminders went, so each goes once.
    number: 42,
    name: 'prep reminders on recipes and planned meals',
    statements: [
      `ALTER TABLE meal_plan ADD COLUMN eat_time TEXT`,
      `CREATE TABLE prep_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
        meal_plan_id INTEGER REFERENCES meal_plan(id) ON DELETE CASCADE,
        words TEXT NOT NULL,
        rule TEXT NOT NULL CHECK(rule IN ('night_before', 'morning_of', 'hours_before')),
        at_time TEXT,
        hours INTEGER CHECK(hours IS NULL OR (hours >= 1 AND hours <= 72)),
        sort_order INTEGER NOT NULL DEFAULT 0,
        CHECK((recipe_id IS NULL) <> (meal_plan_id IS NULL))
      )`,
      `CREATE INDEX idx_prep_steps_recipe ON prep_steps(recipe_id)`,
      `CREATE INDEX idx_prep_steps_meal ON prep_steps(meal_plan_id)`,
      `CREATE TABLE prep_sent (
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, key)
      )`,
    ],
  },
  {
    // Routines: checklists for parts of the day ("Morning"), each with times and steps. A routine belongs to one
    // person with a sign-in (for_user), to a household member without one (for_member), or to everyone (neither).
    // Steps can be every day, on chosen weekdays, or on one night of a cycle that only moves on when that time
    // was finished. routine_ticks and routine_finished remember each day; routine_sent, reminders already sent.
    number: 43,
    name: 'routines: times of day with steps, ticked each day',
    statements: [
      `CREATE TABLE routines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        for_user INTEGER REFERENCES users(id) ON DELETE CASCADE,
        for_member INTEGER REFERENCES household_members(id) ON DELETE CASCADE,
        cycle_length INTEGER CHECK(cycle_length IS NULL OR (cycle_length >= 2 AND cycle_length <= 14)),
        points INTEGER CHECK(points IS NULL OR points >= 0),
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK(for_user IS NULL OR for_member IS NULL)
      )`,
      `CREATE INDEX idx_routines_owner ON routines(owner_id)`,
      `CREATE TABLE routine_times (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        at_time TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_routine_times ON routine_times(routine_id)`,
      `CREATE TABLE routine_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        time_id INTEGER NOT NULL REFERENCES routine_times(id) ON DELETE CASCADE,
        words TEXT NOT NULL,
        rule TEXT NOT NULL DEFAULT 'daily' CHECK(rule IN ('daily', 'weekdays', 'cycle')),
        weekdays TEXT,
        night INTEGER CHECK(night IS NULL OR (night >= 1 AND night <= 14)),
        item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        wait_seconds INTEGER CHECK(wait_seconds IS NULL OR (wait_seconds >= 1 AND wait_seconds <= 3600)),
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_routine_steps_time ON routine_steps(time_id)`,
      `CREATE INDEX idx_routine_steps_item ON routine_steps(item_id)`,
      `CREATE TABLE routine_ticks (
        step_id INTEGER NOT NULL REFERENCES routine_steps(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        by_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
        PRIMARY KEY (step_id, day)
      )`,
      `CREATE TABLE routine_finished (
        time_id INTEGER NOT NULL REFERENCES routine_times(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        night INTEGER,
        points INTEGER,
        by_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
        PRIMARY KEY (time_id, day)
      )`,
      `CREATE TABLE routine_sent (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (user_id, key)
      )`,
    ],
  },
  {
    // Budget with projects and grocery trips. A paid project cost is also a spending entry (project_id, project_cost_id),
    // so the budget reads one place; paid costs already there get their entry here, once. A savings goal can be for a
    // project (money_goals.project_id), and paying a cost can draw from it (money_goal_saved.cost_id). A grocery line can
    // be moved to another store (grocery.store). A trip is one visit to a store, with the receipt total; the entries
    // it made carry trip_id, and a bank charge that matches it is not counted again. No REFERENCES on the added
    // columns: what they point at is cleaned up in code.
    number: 44,
    name: 'budget with projects and grocery trips',
    statements: [
      `ALTER TABLE money_entries ADD COLUMN project_id INTEGER`,
      `ALTER TABLE money_entries ADD COLUMN project_cost_id INTEGER`,
      `ALTER TABLE money_entries ADD COLUMN trip_id INTEGER`,
      `CREATE UNIQUE INDEX idx_money_entries_cost ON money_entries(project_cost_id) WHERE project_cost_id IS NOT NULL`,
      `INSERT INTO money_entries (owner_id, category_id, label, cents, day, note, created_at, project_id, project_cost_id)
        SELECT p.owner_id, NULL, k.label, k.actual_cents, k.paid_on, NULL, strftime('%Y-%m-%dT%H:%M:%S', 'now') || '+00:00', p.id, k.id
        FROM project_costs k JOIN projects p ON p.id = k.project_id WHERE k.paid_on IS NOT NULL AND k.actual_cents IS NOT NULL`,
      `ALTER TABLE money_goals ADD COLUMN project_id INTEGER`,
      `ALTER TABLE money_goal_saved ADD COLUMN cost_id INTEGER`,
      `ALTER TABLE grocery ADD COLUMN store TEXT`,
      `CREATE TABLE shopping_trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store TEXT NOT NULL,
        day TEXT NOT NULL,
        estimate_cents INTEGER CHECK(estimate_cents IS NULL OR estimate_cents >= 0),
        total_cents INTEGER NOT NULL CHECK(total_cents >= 0),
        matched INTEGER NOT NULL DEFAULT 0 CHECK(matched IN (0, 1)),
        bank_account TEXT,
        bank_txn TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_shopping_trips ON shopping_trips(owner_id, day)`,
    ],
  },
  {
    // Receipt photos and savings. A price keeps what was paid (cents) and what was saved on it (saved_cents), so the full price
    // is the two together and a sale never looks like the usual price; it also says which trip it came from, and when it was
    // asked back (claimed_on). A trip keeps what the receipt saved, and its photo (shrunk on the device) in its own table. A store
    // can have a price adjustment window in days. A coupon can be a line from a store's monthly savings book: the thing as the
    // book calls it (item), the day it starts (starts_on), and book = 1. No REFERENCES on the added columns, as in 44.
    number: 45,
    name: 'receipt photos, savings and price drops',
    statements: [
      `CREATE TABLE trip_receipts (
        trip_id INTEGER PRIMARY KEY,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `ALTER TABLE prices ADD COLUMN saved_cents INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE prices ADD COLUMN trip_id INTEGER`,
      `ALTER TABLE prices ADD COLUMN claimed_on TEXT`,
      `ALTER TABLE shopping_trips ADD COLUMN saved_cents INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE stores ADD COLUMN adjust_days INTEGER`,
      `ALTER TABLE coupons ADD COLUMN book INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE coupons ADD COLUMN item TEXT`,
      `ALTER TABLE coupons ADD COLUMN starts_on TEXT`,
    ],
  },
  {
    // A holiday is a plan that comes back each year. `holidays` is the holiday itself and how it finds its
    // day; each year of it is an ordinary plan (plans.ts) with a row in `holiday_years`. Everything a year
    // keeps of its own (who came, cards, gifts, decorations and where they go, countdown steps) hangs off that
    // plan, so a year can be looked back on, and the next one is started from it.
    number: 46,
    name: 'holidays that return each year, with decor plans',
    statements: [
      `CREATE TABLE holidays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        rule TEXT NOT NULL CHECK(rule IN ('fixed', 'weekday', 'manual')),
        month INTEGER CHECK(month IS NULL OR (month >= 1 AND month <= 12)),
        day_of_month INTEGER CHECK(day_of_month IS NULL OR (day_of_month >= 1 AND day_of_month <= 31)),
        weekday INTEGER CHECK(weekday IS NULL OR (weekday >= 0 AND weekday <= 6)),
        nth INTEGER CHECK(nth IS NULL OR nth IN (1, 2, 3, 4, -1)),
        lead_weeks INTEGER NOT NULL DEFAULT 6 CHECK(lead_weeks >= 1 AND lead_weeks <= 26),
        event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
        first_year INTEGER,
        tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_holidays_owner ON holidays(owner_id)`,
      `CREATE TABLE holiday_years (
        plan_id INTEGER PRIMARY KEY REFERENCES plans(id) ON DELETE CASCADE,
        holiday_id INTEGER NOT NULL REFERENCES holidays(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        dinner_time TEXT,
        turkey_pounds REAL CHECK(turkey_pounds IS NULL OR turkey_pounds > 0),
        put_up_on TEXT,
        take_down_on TEXT,
        taken_down_on TEXT,
        budget_cents INTEGER CHECK(budget_cents IS NULL OR budget_cents >= 0),
        notes_next TEXT,
        notes_done INTEGER NOT NULL DEFAULT 0 CHECK(notes_done IN (0, 1)),
        UNIQUE (holiday_id, year)
      )`,
      `CREATE INDEX idx_holiday_years ON holiday_years(holiday_id, year)`,
      // Who came (guest) and who gets a card (card). done: came, or sent.
      `CREATE TABLE holiday_people (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('guest', 'card')),
        name TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        member_id INTEGER REFERENCES household_members(id) ON DELETE SET NULL,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_holiday_people ON holiday_people(plan_id, role)`,
      // A gift idea, from idea to given. cents is what it cost; entry_id is the spending entry made for it.
      `CREATE TABLE holiday_gifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        who TEXT NOT NULL,
        for_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
        for_member INTEGER REFERENCES household_members(id) ON DELETE SET NULL,
        idea TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idea' CHECK(status IN ('idea', 'bought', 'wrapped', 'given')),
        cents INTEGER CHECK(cents IS NULL OR cents >= 0),
        entry_id INTEGER,
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_holiday_gifts ON holiday_gifts(plan_id)`,
      `CREATE INDEX idx_holiday_gifts_for ON holiday_gifts(for_user)`,
      // A decoration and where it goes. thing_id is one of the person's things (kept in a box, which is a place);
      // box_id is a box for one that isn't a thing. fix is what the take-down found; need is what last year found.
      `CREATE TABLE holiday_decor (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        spot TEXT NOT NULL,
        label TEXT NOT NULL,
        thing_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        box_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        put_up INTEGER NOT NULL DEFAULT 0 CHECK(put_up IN (0, 1)),
        taken_down INTEGER NOT NULL DEFAULT 0 CHECK(taken_down IN (0, 1)),
        boxed INTEGER NOT NULL DEFAULT 0 CHECK(boxed IN (0, 1)),
        fix TEXT CHECK(fix IS NULL OR fix IN ('broke', 'out')),
        need TEXT CHECK(need IS NULL OR need IN ('broke', 'out')),
        need_done INTEGER NOT NULL DEFAULT 0 CHECK(need_done IN (0, 1)),
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_holiday_decor ON holiday_decor(plan_id, spot)`,
      // The year's own countdown steps, counted back from dinner. (A frozen turkey's thaw day is worked out
      // from turkey_pounds, not kept here.)
      `CREATE TABLE holiday_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        words TEXT NOT NULL,
        rule TEXT CHECK(rule IS NULL OR rule IN ('night_before', 'morning_of', 'hours_before')),
        at_time TEXT,
        hours INTEGER,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_holiday_steps ON holiday_steps(plan_id)`,
      // Ticks for countdown steps that belong to recipes (the key says which).
      `CREATE TABLE holiday_ticks (
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        PRIMARY KEY (plan_id, key)
      )`,
      // A photo of one spot (the porch, the mantel) is kept with the plan's photos, under the spot's name.
      `ALTER TABLE plan_photos ADD COLUMN spot TEXT`,
    ],
  },
  {
    number: 47,
    name: 'outdoor trips: camping, fishing and hunting parts, each year its own plan',
    statements: [
      // A trip that comes back: each year is a plan (outdoor_trip_years). camping, fishing and hunting are the parts turned on.
      // private: left shared, other people in the house see its name, days and (for fishing) the catch; hunting is never shown.
      `CREATE TABLE outdoor_trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        camping INTEGER NOT NULL DEFAULT 0 CHECK(camping IN (0, 1)),
        fishing INTEGER NOT NULL DEFAULT 0 CHECK(fishing IN (0, 1)),
        hunting INTEGER NOT NULL DEFAULT 0 CHECK(hunting IN (0, 1)),
        private INTEGER NOT NULL DEFAULT 0 CHECK(private IN (0, 1)),
        tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_outdoor_trips_owner ON outdoor_trips(owner_id)`,
      // One year of a trip. The site booking is typed in (words only: no map, no place looked up) and shows on the calendar (event_id).
      `CREATE TABLE outdoor_trip_years (
        plan_id INTEGER PRIMARY KEY REFERENCES plans(id) ON DELETE CASCADE,
        trip_id INTEGER NOT NULL REFERENCES outdoor_trips(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        water TEXT,
        campground TEXT,
        site TEXT,
        confirmation TEXT,
        check_in TEXT,
        check_out TEXT,
        event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
        budget_cents INTEGER CHECK(budget_cents IS NULL OR budget_cents >= 0),
        notes_next TEXT,
        notes_done INTEGER NOT NULL DEFAULT 0 CHECK(notes_done IN (0, 1)),
        UNIQUE (trip_id, year)
      )`,
      `CREATE INDEX idx_outdoor_trip_years ON outdoor_trip_years(trip_id, year)`,
      // The bring list: pack and return, then what each piece needs after the trip (after_trip). A repair is sent to Upkeep (job_id).
      // caliber: for a hunting line that is ammunition, how many rounds to bring.
      `CREATE TABLE outdoor_gear (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        part TEXT NOT NULL CHECK(part IN ('camping', 'fishing', 'hunting')),
        thing_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        quantity REAL,
        caliber TEXT,
        packed INTEGER NOT NULL DEFAULT 0 CHECK(packed IN (0, 1)),
        returned INTEGER NOT NULL DEFAULT 0 CHECK(returned IN (0, 1)),
        after_trip TEXT CHECK(after_trip IS NULL OR after_trip IN ('dry', 'clean', 'repair', 'replace')),
        after_done INTEGER NOT NULL DEFAULT 0 CHECK(after_done IN (0, 1)),
        job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL,
        note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_outdoor_gear ON outdoor_gear(plan_id, part)`,
      // Seasons are dates the person types; a reminder comes remind_days before opening day.
      `CREATE TABLE outdoor_seasons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        part TEXT NOT NULL CHECK(part IN ('fishing', 'hunting')),
        label TEXT NOT NULL,
        opens_on TEXT NOT NULL,
        closes_on TEXT,
        remind_days INTEGER NOT NULL DEFAULT 7 CHECK(remind_days >= 0 AND remind_days <= 120),
        note TEXT
      )`,
      `CREATE INDEX idx_outdoor_seasons ON outdoor_seasons(plan_id)`,
      // The catch log. Fish and water are free words; the lure is one of the person's tackle, or typed.
      `CREATE TABLE outdoor_catch (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        fish TEXT NOT NULL,
        day TEXT NOT NULL,
        water TEXT,
        length_inches REAL CHECK(length_inches IS NULL OR length_inches >= 0),
        weight_lb REAL CHECK(weight_lb IS NULL OR weight_lb >= 0),
        kept INTEGER NOT NULL DEFAULT 0 CHECK(kept IN (0, 1)),
        lure_thing_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        lure TEXT,
        frozen INTEGER NOT NULL DEFAULT 0 CHECK(frozen IN (0, 1)),
        note TEXT
      )`,
      `CREATE INDEX idx_outdoor_catch ON outdoor_catch(plan_id)`,
      // The harvest log. The animal is free words: nothing is assumed.
      `CREATE TABLE outdoor_harvest (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        animal TEXT NOT NULL,
        day TEXT NOT NULL,
        place TEXT,
        tag_number TEXT,
        weight_lb REAL CHECK(weight_lb IS NULL OR weight_lb >= 0),
        frozen INTEGER NOT NULL DEFAULT 0 CHECK(frozen IN (0, 1)),
        note TEXT
      )`,
      `CREATE INDEX idx_outdoor_harvest ON outdoor_harvest(plan_id)`,
    ],
  },
  {
    number: 48,
    name: 'things: no longer have it, insured, asset numbers, your own fields',
    statements: [
      // A thing that is gone (sold, given away, thrown out, stolen) stays as a record: gone_on is the day, gone_how says
      // which (checked in the code, so a later feature can add its own), gone_to is who it went to in free words.
      `ALTER TABLE items ADD COLUMN gone_on TEXT`,
      `ALTER TABLE items ADD COLUMN gone_how TEXT`,
      `ALTER TABLE items ADD COLUMN gone_to TEXT`,
      `ALTER TABLE items ADD COLUMN gone_cents INTEGER`,
      `ALTER TABLE items ADD COLUMN insured INTEGER NOT NULL DEFAULT 0`,
      // 1, 2, 3 ... in order for each person's things, shown as 000-001. Things already kept are numbered in the order they were made.
      `ALTER TABLE items ADD COLUMN asset_no INTEGER`,
      `UPDATE items SET asset_no = (SELECT COUNT(*) FROM items j WHERE j.owner_id = items.owner_id AND j.id <= items.id)`,
      `CREATE UNIQUE INDEX idx_items_asset ON items(owner_id, asset_no)`,
      // A person's own fields on one thing, beside the fields of its kind.
      `CREATE TABLE item_fields (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        value TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_item_fields_item ON item_fields(item_id, sort_order)`,
    ],
  },
  {
    number: 49,
    name: 'things: where a thing was brought in from (the reference its other app gave it)',
    statements: [
      // Bringing the same file in twice finds what is already here by this reference. Null for a thing made here.
      `ALTER TABLE items ADD COLUMN import_ref TEXT`,
    ],
  },
  {
    number: 50,
    name: 'entertaining: lists of titles, and titles kept only on a list',
    statements: [
      // A person's own lists. builtin is 'to_watch' or 'wanted' for the two every person has (they cannot be renamed, shared or removed).
      // A shared list is seen, and added to, by everyone who signs in here. An unshared list is only its owner's.
      `CREATE TABLE media_lists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        builtin TEXT,
        shared INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_media_lists_owner ON media_lists(owner_id, sort_order)`,
      // The titles on a list, in the order the person chose. The Wanted list has no rows here: it is drawn from media.wanted.
      `CREATE TABLE media_list_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        list_id INTEGER NOT NULL REFERENCES media_lists(id) ON DELETE CASCADE,
        media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        UNIQUE (list_id, media_id)
      )`,
      `CREATE INDEX idx_media_list_items_media ON media_list_items(media_id)`,
      // 1 for a title that is only on a list or wanted: not owned, so it stays out of the Collection and everything that counts what is owned, until a copy is added.
      `ALTER TABLE media ADD COLUMN listed_only INTEGER NOT NULL DEFAULT 0`,
      // Titles marked wanted with no copy move to the Wanted list (the wanted column and its data stay as they are).
      `UPDATE media SET listed_only = 1 WHERE wanted = 1 AND NOT EXISTS (SELECT 1 FROM media_copies c WHERE c.media_id = media.id)`,
    ],
  },
  {
    number: 51,
    name: 'home services: links to programs at home, who sees each, and what each person pins',
    // Home services: links to the programs run at home. The person in charge keeps them; `who` says who sees each (everyone, the
    // people listed in home_service_people, or only the person in charge). Each person pins the ones they want on their Home page.
    // There is no place for a password. url_at says where the first address works (any, home or away); the second, if there is one, is home or away.
    statements: [
      `CREATE TABLE home_services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        url_at TEXT NOT NULL DEFAULT 'any' CHECK (url_at IN ('any', 'home', 'away')),
        url2 TEXT,
        url2_at TEXT CHECK (url2_at IN ('home', 'away')),
        icon TEXT NOT NULL DEFAULT 'link',
        color TEXT NOT NULL DEFAULT 'brown',
        grp TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        who TEXT NOT NULL DEFAULT 'everyone' CHECK (who IN ('everyone', 'chosen', 'me')),
        guests INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE home_service_people (
        service_id INTEGER NOT NULL REFERENCES home_services(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (service_id, user_id)
      )`,
      `CREATE TABLE home_service_pins (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        service_id INTEGER NOT NULL REFERENCES home_services(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, service_id)
      )`,
    ],
  },
  {
    number: 52,
    name: 'guns and ammunition: private kinds, and who a private thing is shared with',
    // A kind with a `guard` ('firearm' or 'ammo') holds private things: kept out of the Home page, the reminders, the assistant, the
    // home report and a general search, and shared only with the people chosen for each one (item_shares).
    statements: [
      `ALTER TABLE kinds ADD COLUMN guard TEXT`,
      `CREATE TABLE item_shares (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (item_id, user_id)
      )`,
    ],
  },
  {
    number: 53,
    name: 'personal keys: named keys for a voice shortcut, each with a short list of what it may do',
    // A personal key opens only the few things in `can` (a comma list of action names), for its owner, and only while `is_on`. The key itself
    // is shown once and never kept: only its SHA-256 hash is (key_hash), and its last four letters (hint) so the person can tell keys apart.
    statements: [
      `CREATE TABLE personal_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        hint TEXT NOT NULL,
        can TEXT NOT NULL,
        is_on INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        last_used_on TEXT
      )`,
      `CREATE INDEX idx_personal_keys_owner ON personal_keys(owner_id)`,
    ],
  },
  {
    number: 54,
    name: 'half-star ratings on titles',
    // A person's own rating of a title, in half stars: 1 is half a star, 10 is five stars; null is not rated. A title belongs to one person,
    // so a rating is theirs alone. (A Letterboxd link, when known, is kept with the title's other catalog ids.)
    statements: [
      `ALTER TABLE media ADD COLUMN stars INTEGER`,
    ],
  },
  {
    number: 55,
    name: 'goals on plans, holidays, trips and projects: what a goal belongs to, its own cost lines, and when its plan was settled',
    // A goal (money_goals) can belong to a plan (a holiday's or trip's year is a plan too) as well as to a project (project_id, since 33), or to nothing.
    // `settled_on` is the day the person answered where a ended plan's leftover goes, or what covers a shortfall: asked once, never moved by itself.
    // A goal's own lines are the costs the person types; `cents` empty means no price yet, and `hidden_from` is a person who must not see the line or its amount.
    statements: [
      `ALTER TABLE money_goals ADD COLUMN plan_id INTEGER`,
      `ALTER TABLE money_goals ADD COLUMN settled_on TEXT`,
      `CREATE TABLE money_goal_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES money_goals(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        cents INTEGER CHECK(cents IS NULL OR cents >= 0),
        hidden_from INTEGER,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_goal_lines ON money_goal_lines(goal_id)`,
    ],
  },
  {
    number: 56,
    name: 'pet routines: a routine can be a pet\'s, and each tick keeps when it was made',
    // A routine can belong to a pet (routines.for_pet), shown on the pet's page and on every person's front page; only one of for_user, for_member
    // and for_pet is set (checked in code). No REFERENCES: a pet's routines are taken away in code when the pet is removed. A tick already kept
    // who made it (by_user); now it keeps when (ticked_at, a UTC stamp), so the others read "Done at 7:10 by Sam". Ticks from before have none.
    statements: [
      `ALTER TABLE routines ADD COLUMN for_pet INTEGER`,
      `ALTER TABLE routine_ticks ADD COLUMN ticked_at TEXT`,
    ],
  },
  {
    number: 57,
    name: "workouts (a routine with a kind, steps that carry numbers, ticks that keep them) and a person's own measures",
    // routines.kind is 'plain' (as before) or 'workout'. A workout step can carry numbers (sets, reps, a weight, minutes, a distance, with the
    // units the person typed): on the step they are what it usually is; on a tick (routine_ticks) they are what was done that day, and "last time" is
    // read from the latest earlier tick. Measures are a person's own: a name, a unit, an optional target, and dated entries. They belong to one
    // person (owner_id) and are only ever read with that person's id: no sharing, not even for the person in charge.
    statements: [
      `ALTER TABLE routines ADD COLUMN kind TEXT NOT NULL DEFAULT 'plain'`,
      `ALTER TABLE routine_steps ADD COLUMN sets INTEGER`,
      `ALTER TABLE routine_steps ADD COLUMN reps INTEGER`,
      `ALTER TABLE routine_steps ADD COLUMN weight REAL`,
      `ALTER TABLE routine_steps ADD COLUMN weight_unit TEXT`,
      `ALTER TABLE routine_steps ADD COLUMN minutes REAL`,
      `ALTER TABLE routine_steps ADD COLUMN distance REAL`,
      `ALTER TABLE routine_steps ADD COLUMN distance_unit TEXT`,
      `ALTER TABLE routine_ticks ADD COLUMN sets INTEGER`,
      `ALTER TABLE routine_ticks ADD COLUMN reps INTEGER`,
      `ALTER TABLE routine_ticks ADD COLUMN weight REAL`,
      `ALTER TABLE routine_ticks ADD COLUMN weight_unit TEXT`,
      `ALTER TABLE routine_ticks ADD COLUMN minutes REAL`,
      `ALTER TABLE routine_ticks ADD COLUMN distance REAL`,
      `ALTER TABLE routine_ticks ADD COLUMN distance_unit TEXT`,
      `CREATE TABLE measures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        target REAL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_measures_owner ON measures(owner_id)`,
      `CREATE TABLE measure_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        measure_id INTEGER NOT NULL REFERENCES measures(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        value REAL NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_measure_entries ON measure_entries(measure_id, day)`,
    ],
  },
  {
    number: 58,
    name: 'use Life Is from an AI app: the apps that registered, each person\'s connections, and a log of what they read and added',
    // ai_clients is an AI app that registered itself (OAuth client registration). ai_connections is one person's allowing of one app: the sections
    // it may read (a comma list, empty at first), whether it may add things, and the hashes of its sign-in code and tokens (only SHA-256 hashes are kept,
    // never a token). A connection that is cut off, unused for 90 days, or ended by the household switch keeps its row, so the log still names it:
    // ended_at is set and every hash is cleared. ai_log is one line per thing read or added, kept 90 days; added_ids lets an add be undone.
    // No data from another section is copied here: the log holds only a plain sentence and the ids of rows the connection itself added.
    statements: [
      `CREATE TABLE ai_clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        redirect_uris TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE ai_connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        client_id TEXT NOT NULL,
        app_name TEXT NOT NULL,
        name TEXT NOT NULL,
        sections TEXT NOT NULL,
        may_add INTEGER NOT NULL DEFAULT 0,
        code_hash TEXT, code_challenge TEXT, code_redirect TEXT, code_expires_at TEXT,
        access_hash TEXT, access_expires_at TEXT,
        refresh_hash TEXT, old_refresh_hash TEXT, old_refresh_until TEXT,
        created_at TEXT NOT NULL,
        last_used_on TEXT,
        ended_at TEXT
      )`,
      `CREATE INDEX idx_ai_connections_owner ON ai_connections(owner_id)`,
      `CREATE TABLE ai_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        connection_id INTEGER NOT NULL REFERENCES ai_connections(id) ON DELETE CASCADE,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        kind TEXT NOT NULL,
        what TEXT NOT NULL,
        added_kind TEXT,
        added_ids TEXT,
        undone_at TEXT
      )`,
      `CREATE INDEX idx_ai_log_owner ON ai_log(owner_id, id)`,
    ],
  },
  {
    number: 59,
    name: "Don't forget: what a person pushed away for a while",
    // One row per person and line (pantry-12, project-3, job-5, bill-8). `until` is the last day it stays out of sight; `sig` is what the thing looked like
    // when put off with Not now, so a change brings it back (empty for Later, which only waits). Nothing else about the lines is kept.
    statements: [
      `CREATE TABLE dont_forget_hidden (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        until TEXT NOT NULL,
        sig TEXT,
        PRIMARY KEY (user_id, key)
      )`,
    ],
  },
  {
    number: 60,
    name: 'Routines closed on the front page for a day',
    // One row per person, routine time and day that person closed it on Home (Close for today), so it stays closed on all their
    // devices. Nothing in the routine changes. Rows older than a week are cleared when a new one is added.
    statements: [
      `CREATE TABLE routine_closed (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        time_id INTEGER NOT NULL REFERENCES routine_times(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        PRIMARY KEY (user_id, time_id, day)
      )`,
    ],
  },
  {
    number: 61,
    name: 'A step that repeats every other day, or every few days',
    // The step's rule column has a CHECK that only allows daily, weekdays and cycle, and a table cannot be rebuilt here. So a step
    // that repeats keeps rule = 'daily' and says how often (every_days, 2 to 30) and the day it counts from (every_from). The
    // code reads a step with every_days as the rule 'every'.
    statements: [
      `ALTER TABLE routine_steps ADD COLUMN every_days INTEGER`,
      `ALTER TABLE routine_steps ADD COLUMN every_from TEXT`,
    ],
  },
  {
    number: 62,
    name: 'The parts a plan uses',
    // Which parts a plan shows (Food, Helpers and tasks, Bring list...), as their keys joined by commas (plans.ts PLAN_PARTS).
    // NULL for a plan made before: it shows the parts it has something in.
    statements: [
      `ALTER TABLE plans ADD COLUMN parts TEXT`,
    ],
  },
  {
    number: 63,
    name: 'After the trip on any plan',
    // For a thing on a plan's Bring list: whether it is back home, what it needs (dry, clean, repair, replace: the same words as a
    // trip's gear), whether that is done, and the Upkeep job a repair made (so it is made once).
    statements: [
      `ALTER TABLE plan_items ADD COLUMN returned INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE plan_items ADD COLUMN after_trip TEXT CHECK(after_trip IS NULL OR after_trip IN ('dry', 'clean', 'repair', 'replace'))`,
      `ALTER TABLE plan_items ADD COLUMN after_done INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE plan_items ADD COLUMN job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 64,
    name: "A holiday's year shows its parts",
    // A holiday's year opens as a plan, which shows only the parts it has checked. Years made before this have guests,
    // cards, gifts and decorations that no part was checked for, so check them (and Food and Budget, which every year had).
    // No table changes. A part listed twice does no harm: parts are read as a set.
    statements: [
      `UPDATE plans SET parts = COALESCE(parts || ',', 'tasks,bring,') || 'food,guests,cards,gifts,decorations,budget' WHERE id IN (SELECT plan_id FROM holiday_years)`,
    ],
  },
  {
    number: 65,
    name: 'Food works the same on any plan',
    // served_at is when the food is served (HH:MM); food_kind is 'meal' or 'refreshments' (NULL reads as a meal). A recipe on the plan
    // can start frozen (thaw_pounds). plan_food is food that is bought or brought, not cooked from a recipe.
    // A holiday year's dinner time and frozen turkey carry over: the time to served_at, the weight to a Turkey line that thaws.
    // (holiday_years.dinner_time and turkey_pounds stay in place, unused.)
    statements: [
      `ALTER TABLE plans ADD COLUMN served_at TEXT`,
      `ALTER TABLE plans ADD COLUMN food_kind TEXT CHECK(food_kind IS NULL OR food_kind IN ('meal', 'refreshments'))`,
      `ALTER TABLE plan_items ADD COLUMN thaw_pounds REAL`,
      `CREATE TABLE plan_food (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        brought_by TEXT,
        thaw_pounds REAL,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_plan_food ON plan_food(plan_id)`,
      `UPDATE plans SET served_at = (SELECT y.dinner_time FROM holiday_years y WHERE y.plan_id = plans.id) WHERE id IN (SELECT plan_id FROM holiday_years WHERE dinner_time IS NOT NULL)`,
      `INSERT INTO plan_food (plan_id, label, thaw_pounds, done, sort_order) SELECT plan_id, 'Turkey', turkey_pounds, 0, 1 FROM holiday_years WHERE turkey_pounds IS NOT NULL`,
      `UPDATE holiday_ticks SET key = 'f' || (SELECT f.id FROM plan_food f WHERE f.plan_id = holiday_ticks.plan_id) WHERE key = 'thaw' AND plan_id IN (SELECT plan_id FROM plan_food)`,
      `DELETE FROM holiday_ticks WHERE key = 'thaw'`,
    ],
  },
  {
    number: 66,
    name: 'A yearly plan can find its day more ways, and come back every few years',
    // `holidays.rule` keeps one of its three values (the table cannot be rebuilt), so a weekday on or after a date and a
    // day on another calendar are kept as 'manual' there, with rule_kind ('after' or 'calendar') saying what they are.
    // 'after' uses month, day_of_month and weekday. 'calendar' uses calendar ('chinese', 'hebrew' or 'islamic'), cal_month
    // (the calendar's own month, as holidayDates.ts lists it) and cal_day. any rule can skip years: every_years is 2 to 10,
    // counted from every_from, the year it began. Rows made before read as they always did: all of these are NULL.
    statements: [
      `ALTER TABLE holidays ADD COLUMN rule_kind TEXT CHECK(rule_kind IS NULL OR rule_kind IN ('after', 'calendar'))`,
      `ALTER TABLE holidays ADD COLUMN calendar TEXT CHECK(calendar IS NULL OR calendar IN ('chinese', 'hebrew', 'islamic'))`,
      `ALTER TABLE holidays ADD COLUMN cal_month TEXT`,
      `ALTER TABLE holidays ADD COLUMN cal_day INTEGER CHECK(cal_day IS NULL OR (cal_day >= 1 AND cal_day <= 30))`,
      `ALTER TABLE holidays ADD COLUMN every_years INTEGER CHECK(every_years IS NULL OR (every_years >= 2 AND every_years <= 10))`,
      `ALTER TABLE holidays ADD COLUMN every_from INTEGER`,
    ],
  },
  {
    number: 67,
    name: 'Traditions, when and where, and an upkeep job on a plan',
    // Traditions: the short lines a plan keeps of what is always done ("Grandpa carves"), each checked off for the year.
    // plan_traditions is read like plan_food: its own table, copied unchecked when a year starts from the last.
    statements: [
      `CREATE TABLE plan_traditions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        words TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        sort_order INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX idx_plan_traditions ON plan_traditions(plan_id)`,
      // When and where: a start time, an optional end time (both as 18:30) and a place in the person's own words.
      `ALTER TABLE plans ADD COLUMN start_time TEXT`,
      `ALTER TABLE plans ADD COLUMN end_time TEXT`,
      `ALTER TABLE plans ADD COLUMN place TEXT`,
      // An upkeep job on a plan is a task line with plan_items.job_id set (that column came with migration 63). job_seen is the
      // last time it was marked done in Upkeep when the line was added (or last unchecked): the line is done once the job has
      // been marked done since. The plan never changes or removes the job.
      `ALTER TABLE plan_items ADD COLUMN job_seen INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 68,
    name: 'Things with pieces',
    // A thing lists its pieces as light lines (pieces.ts). `state` is here, missing or broken. A piece that is replaced every so often
    // becomes its own Upkeep job (job_id). The thing remembers when its pieces were last checked and how many were missing then.
    statements: [
      `CREATE TABLE item_pieces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        place TEXT,
        state TEXT NOT NULL DEFAULT 'here' CHECK(state IN ('here', 'missing', 'broken')),
        every_n INTEGER,
        every_unit TEXT,
        job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_item_pieces ON item_pieces(item_id)`,
      `ALTER TABLE items ADD COLUMN pieces_checked_on TEXT`,
      `ALTER TABLE items ADD COLUMN pieces_checked_missing INTEGER`,
    ],
  },
  {
    number: 69,
    name: "a private scratch list of jottings for each person, and the minutes it takes to get to a calendar event",
    // A jotting is one stray thought, seen only by the person who wrote it. travel_minutes is typed by the person (nothing is
    // looked up): the morning reminder says when to leave. Events made before read as they always did: it is NULL.
    statements: [
      `CREATE TABLE jottings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_jottings_owner ON jottings(owner_id, done, id)`,
      `ALTER TABLE events ADD COLUMN travel_minutes INTEGER CHECK(travel_minutes IS NULL OR (travel_minutes >= 1 AND travel_minutes <= 720))`,
    ],
  },
  {
    number: 70,
    name: 'medicines: a private list for a person, a child or a pet, kept as steps in a routine',
    // Life Is only keeps what the person types and reminds them. The keeper (owner_id) sees the list, and the people they choose
    // (medicine_shares). `left_count` is how many doses are left, counted down as the routine step is checked and back up when it
    // is unchecked. A medicine shows in a routine as a step (routine_steps.medicine_id): the step's own words stay a plain
    // placeholder, and the name is read from here only for people who may see the medicine.
    statements: [
      `CREATE TABLE medicines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        for_member INTEGER REFERENCES household_members(id) ON DELETE CASCADE,
        for_pet INTEGER REFERENCES pets(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        dose TEXT,
        when_taken TEXT,
        left_count INTEGER CHECK(left_count IS NULL OR left_count >= 0),
        per_dose INTEGER NOT NULL DEFAULT 1 CHECK(per_dose >= 1 AND per_dose <= 99),
        fill_size INTEGER CHECK(fill_size IS NULL OR fill_size >= 1),
        prescriber_name TEXT,
        prescriber_phone TEXT,
        pharmacy_name TEXT,
        pharmacy_phone TEXT,
        reason TEXT,
        note TEXT,
        photo_type TEXT,
        photo BLOB,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK(for_member IS NULL OR for_pet IS NULL)
      )`,
      `CREATE INDEX idx_medicines_owner ON medicines(owner_id)`,
      `CREATE TABLE medicine_shares (
        medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (medicine_id, user_id)
      )`,
      `ALTER TABLE routine_steps ADD COLUMN medicine_id INTEGER REFERENCES medicines(id) ON DELETE CASCADE`,
      `CREATE INDEX idx_routine_steps_medicine ON routine_steps(medicine_id)`,
    ],
  },
  {
    number: 72,
    name: 'splitting a bill or a purchase, and savings pots',
    // A split is kept by whoever made it. Each person in it is a row in split_shares: a person who signs in (user_id) or a
    // typed name (name), which is only a label. `paid` marks who paid the whole; the others owe their share to that one,
    // until settled_on says it was paid back outside Life Is. A pot is money set aside with no target: signed lines, a day
    // each. Pots are private to the owner unless shared by name, the way spending categories are.
    statements: [
      `CREATE TABLE splits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        what TEXT NOT NULL,
        total_cents INTEGER NOT NULL CHECK(total_cents > 0),
        day TEXT NOT NULL,
        note TEXT,
        entry_id INTEGER REFERENCES money_entries(id) ON DELETE SET NULL,
        job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_splits_creator ON splits(creator_id, day)`,
      `CREATE TABLE split_shares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        split_id INTEGER NOT NULL REFERENCES splits(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name TEXT,
        cents INTEGER NOT NULL CHECK(cents >= 0),
        paid INTEGER NOT NULL DEFAULT 0 CHECK(paid IN (0, 1)),
        settled_on TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        CHECK((user_id IS NOT NULL AND name IS NULL) OR (user_id IS NULL AND name IS NOT NULL))
      )`,
      `CREATE INDEX idx_split_shares ON split_shares(split_id, sort_order)`,
      `CREATE INDEX idx_split_shares_user ON split_shares(user_id)`,
      `CREATE TABLE money_pots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        closed_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_pots ON money_pots(owner_id)`,
      `CREATE TABLE money_pot_shares (
        pot_id INTEGER NOT NULL REFERENCES money_pots(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (pot_id, user_id)
      )`,
      `CREATE TABLE money_pot_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pot_id INTEGER NOT NULL REFERENCES money_pots(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        day TEXT NOT NULL,
        cents INTEGER NOT NULL CHECK(cents <> 0),
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_money_pot_lines ON money_pot_lines(pot_id, day)`,
    ],
  },
  {
    number: 74,
    name: 'Renters',
    // An upkeep job can be the landlord's (landlord, asked_on, fixed_on); each note written to ask is kept with its date. One lease
    // per person. A move-in and move-out record is rooms (a condition note for each visit) with the person's own dated photos.
    statements: [
      `ALTER TABLE upkeep_jobs ADD COLUMN landlord INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE upkeep_jobs ADD COLUMN asked_on TEXT`,
      `ALTER TABLE upkeep_jobs ADD COLUMN fixed_on TEXT`,
      `CREATE TABLE landlord_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_landlord_notes ON landlord_notes(job_id)`,
      `CREATE TABLE leases (
        owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        start_day TEXT,
        end_day TEXT,
        rent_day INTEGER,
        deposit_cents INTEGER,
        landlord_name TEXT,
        landlord_contact TEXT,
        notice_day TEXT,
        notice_label TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE rental_rooms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        in_note TEXT,
        out_note TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_rental_rooms ON rental_rooms(owner_id, sort_order)`,
      `CREATE TABLE rental_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id INTEGER NOT NULL REFERENCES rental_rooms(id) ON DELETE CASCADE,
        phase TEXT NOT NULL CHECK(phase IN ('in', 'out')),
        day TEXT NOT NULL,
        type TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_rental_photos ON rental_photos(room_id, phase)`,
    ],
  },
  {
    number: 75,
    name: 'A project keeps pictures: ideas to aim for, and its own work',
    // Like plan_photos: a picture kept here (its bytes) or only linked from a photo library (which one: asset_id).
    // kind says whether it is an 'idea' (what the person is aiming for) or 'mine' (their own work).
    statements: [
      `CREATE TABLE project_pictures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK(source IN ('kept', 'immich')),
        kind TEXT NOT NULL CHECK(kind IN ('idea', 'mine')),
        asset_id TEXT,
        type TEXT,
        bytes BLOB,
        caption TEXT,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_project_pictures ON project_pictures(project_id, sort_order)`,
    ],
  },
  {
    number: 76,
    name: "a person's own private records: checkups, a daily check-in, and an incident log",
    // All three belong to one person (owner_id) and are only ever read with that person's id: no sharing, not even for the person in charge.
    // checkups: a name, how often (every_n weeks, months or years), the day of the last one, an optional note and cost in cents.
    // checkins: one a day (unique per person and day): sleep hours, glasses of water, energy 1 to 5, one line; each may be empty.
    // incidents: dated entries. written_at is when it was first written (a UTC stamp): for 24 hours after that it can be changed or taken
    // away, then it can only be added to (incident_additions, which are never changed). A restore keeps written_at, so the record still holds up.
    statements: [
      `CREATE TABLE checkups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        every_n INTEGER NOT NULL CHECK(every_n >= 1 AND every_n <= 999),
        every_unit TEXT NOT NULL CHECK(every_unit IN ('week', 'month', 'year')),
        last_on TEXT,
        note TEXT,
        cost_cents INTEGER,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_checkups_owner ON checkups(owner_id)`,
      `CREATE TABLE checkins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        sleep_hours REAL,
        water INTEGER,
        energy INTEGER CHECK(energy IS NULL OR (energy >= 1 AND energy <= 5)),
        line TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(owner_id, day)
      )`,
      `CREATE TABLE incidents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        happened_on TEXT NOT NULL,
        happened_time TEXT,
        what TEXT NOT NULL,
        who TEXT,
        kept TEXT,
        written_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_incidents_owner ON incidents(owner_id, happened_on)`,
      `CREATE TABLE incident_additions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
        words TEXT NOT NULL,
        written_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_incident_additions ON incident_additions(incident_id)`,
    ],
  },
  {
    number: 79,
    name: 'the garden: plants kept in places, harvests, photos and frost dates',
    statements: [
      // A plant is a thing (items) in a place; this adds what only a plant has. Its watering is a chore (upkeep_jobs) so it can be given to a child.
      `CREATE TABLE plants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL UNIQUE REFERENCES items(id) ON DELETE CASCADE,
        crop TEXT,
        outdoor INTEGER NOT NULL DEFAULT 1 CHECK(outdoor IN (0, 1)),
        water_every INTEGER CHECK(water_every IS NULL OR water_every > 0),
        water_job_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE SET NULL,
        planted_on TEXT,
        how_it_did TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_plants_owner ON plants(owner_id)`,
      `CREATE TABLE plant_harvests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plant_id INTEGER NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        amount REAL CHECK(amount IS NULL OR amount >= 0),
        unit TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_plant_harvests ON plant_harvests(plant_id, day)`,
      // A photo kept here (its bytes), or only linked from a photo library (which one: asset_id), as plan_photos does.
      `CREATE TABLE plant_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plant_id INTEGER NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK(source IN ('kept', 'immich')),
        asset_id TEXT,
        type TEXT,
        bytes BLOB,
        caption TEXT,
        sort_order INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_plant_photos ON plant_photos(plant_id, sort_order)`,
      // The town's usual last spring frost and first fall frost, as MM-DD: worked out from past years, or typed.
      `CREATE TABLE garden_frost (
        owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        last_spring TEXT,
        first_fall TEXT,
        how TEXT NOT NULL CHECK(how IN ('weather', 'typed')),
        worked_out_on TEXT
      )`,
    ],
  },
  {
    // Two things in one block. A busy-times link (busy.ts): like the shared house manual's link, but its page holds only
    // blocks of busy time. And a second, locked backup copy sent off the computer (backupCopy.ts): one row for the whole
    // Life Is. `secret` and `passphrase` are sealed; nothing readable is stored.
    number: 80,
    name: 'busy-times link and a second backup copy',
    statements: [
      `CREATE TABLE busy_shares (
        owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        expires_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE backup_copy (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        place TEXT NOT NULL CHECK(place IN ('webdav', 'folder')),
        address TEXT,
        username TEXT,
        secret TEXT,
        passphrase TEXT NOT NULL,
        last_at TEXT,
        last_ok INTEGER,
        last_note TEXT,
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // Caring for a parent (care.ts): a person you look after, who is a household member with no sign-in, with everything filed
    // under their name: visits (appointments and rides), contacts, papers (name and date only) and a short dated care log. The
    // keeper can share the person with chosen people. Their medicines are the ordinary medicines (`for_member`).
    number: 86,
    name: 'caring for a parent: visits, contacts, papers and a care log',
    statements: [
      `CREATE TABLE care_people (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        member_id INTEGER NOT NULL UNIQUE REFERENCES household_members(id) ON DELETE CASCADE,
        relation TEXT,
        emergency TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_care_people ON care_people(owner_id)`,
      `CREATE TABLE care_shares (
        care_id INTEGER NOT NULL REFERENCES care_people(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (care_id, user_id)
      )`,
      `CREATE TABLE care_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        care_id INTEGER NOT NULL REFERENCES care_people(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('appointment', 'ride')),
        title TEXT NOT NULL,
        day TEXT NOT NULL,
        time TEXT,
        place TEXT,
        driver TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_care_visits ON care_visits(care_id, day)`,
      `CREATE TABLE care_contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        care_id INTEGER NOT NULL REFERENCES care_people(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        role TEXT,
        phone TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE care_papers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        care_id INTEGER NOT NULL REFERENCES care_people(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        held_on TEXT,
        where_kept TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE care_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        care_id INTEGER NOT NULL REFERENCES care_people(id) ON DELETE CASCADE,
        author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        day TEXT NOT NULL,
        words TEXT NOT NULL,
        written_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_care_log ON care_log(care_id, day)`,
    ],
  },
  {
    // Household people (household.ts): children and pets belong to the whole household, not to one sign-in. `shared` says so (a person
    // cared for stays private to whoever added them, so they stay 0). `in_charge` marks a person in charge, who alone removes a child or pet.
    // The sign-in that set up Life Is starts as a person in charge.
    number: 87,
    name: 'household people: children and pets shared by every adult, and people in charge',
    statements: [
      `ALTER TABLE household_members ADD COLUMN shared INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE pets ADD COLUMN shared INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE users ADD COLUMN in_charge INTEGER NOT NULL DEFAULT 0`,
      `UPDATE household_members SET shared = 1 WHERE id NOT IN (SELECT member_id FROM care_people)`,
      `UPDATE pets SET shared = 1`,
      `UPDATE users SET in_charge = 1 WHERE is_admin = 1`,
    ],
  },
  {
    number: 88,
    name: 'kinds of sign-in: adult, kid and helper, with an end date, and what a helper is shared',
    statements: [
      // Every sign-in so far is an adult. A kid sign-in is tied to a child (household_members.id); a helper may have an end date.
      `ALTER TABLE users ADD COLUMN kind TEXT NOT NULL DEFAULT 'adult'`,
      `ALTER TABLE users ADD COLUMN member_id INTEGER`,
      `ALTER TABLE users ADD COLUMN ends_on TEXT`,
      `ALTER TABLE users ADD COLUMN made_by INTEGER`,
      `CREATE TABLE helper_shares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        helper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        part TEXT NOT NULL,
        shared_by INTEGER,
        created_at TEXT NOT NULL,
        UNIQUE (helper_id, part)
      )`,
    ],
  },
  {
    number: 89,
    name: 'the kitchen and the calendar are household-wide, with a just-me box on events and plans',
    statements: [
      // Nothing is moved or merged: every row keeps the sign-in that added it. An event or plan marked just_me is seen only by that sign-in.
      `ALTER TABLE events ADD COLUMN just_me INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE plans ADD COLUMN just_me INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 90,
    name: 'outside services an adult turned on for a kid sign-in',
    statements: [
      // One row per kid and service. A kid reaches an outside service (a look-up, see core/src/lookups.ts) only while its row is here.
      `CREATE TABLE kid_services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kid_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        service TEXT NOT NULL,
        set_by INTEGER,
        created_at TEXT NOT NULL,
        UNIQUE (kid_id, service)
      )`,
    ],
  },
  {
    number: 91,
    name: 'the shared list of kinds, and "Safe for" answers on things',
    statements: [
      // Nothing is changed or removed. `ready` is the key of the ready-made kind a kind was made from (core/src/catalog.ts), null for the person's own.
      `ALTER TABLE kinds ADD COLUMN ready TEXT`,
      `ALTER TABLE kinds ADD COLUMN safe_for INTEGER NOT NULL DEFAULT 0`,
      // A detail that shows only when another field has one of some values, as JSON: {"field":"Material","is":["Cast iron"]}. Null: always.
      `ALTER TABLE kind_fields ADD COLUMN shown_for TEXT`,
      // No row is "Not sure". Only a yes or a no is ever kept.
      `CREATE TABLE item_safe_for (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        use TEXT NOT NULL CHECK (use IN ('oven', 'microwave', 'stovetop', 'dishwasher', 'freezer', 'broiler')),
        answer TEXT NOT NULL CHECK (answer IN ('yes', 'no')),
        max_temp_f INTEGER,
        stoves TEXT,
        note TEXT,
        PRIMARY KEY (item_id, use)
      )`,
    ],
  },
  {
    number: 92,
    name: 'the day a bill or a goal was made, as the person had it',
    statements: [
      // Nothing is changed, filled in or removed. The person's own day (2046-03-05) when a NEW bill or goal was made, so the month it counts from does not follow UTC. Null: the first 7 characters of created_at, as before.
      `ALTER TABLE upkeep_jobs ADD COLUMN made_on TEXT`,
      `ALTER TABLE money_goals ADD COLUMN made_on TEXT`,
    ],
  },
  {
    number: 98,
    name: 'an AI connection may change pantry amounts, off unless the person checks it',
    statements: [
      `ALTER TABLE ai_connections ADD COLUMN may_change_pantry INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 99,
    name: 'other names for a food, what a cup of it weighs, and foods that are never bought',
    statements: [
      // Nothing kept is changed, filled in or removed. Old recipe lines stay linked as they were until the person joins two foods.
      // Another name the person has for one of their ingredients ("scallions" for green onions), so a line that says it
      // is linked to the right one. same = 0 is the answer "these are not the same food", kept so it is not asked twice.
      `CREATE TABLE ingredient_names (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        same INTEGER NOT NULL DEFAULT 1 CHECK(same IN (0, 1)),
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, key, ingredient_id)
      )`,
      // What one of a unit of this food is in another kind of unit: 1 cup of flour is 120 g, 1 head of garlic is 10
      // cloves. An empty unit is one of it. This is what lets cups in a recipe come out of pounds in the pantry.
      `CREATE TABLE ingredient_measures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        unit TEXT NOT NULL DEFAULT '',
        quantity REAL NOT NULL CHECK(quantity > 0),
        equals_unit TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_ingredient_measures ON ingredient_measures(ingredient_id)`,
      // never_buy: a recipe may name it, and it never goes on the grocery list (water). staple: always in the house,
      // so it is not shopped for or asked about unless the pantry says there is none left.
      `ALTER TABLE ingredients ADD COLUMN never_buy INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ingredients ADD COLUMN staple INTEGER NOT NULL DEFAULT 0`,
      // The amount was worked out with a kitchen estimate (a cup of flour is about 120 g), so it is shown as "about".
      `ALTER TABLE pantry ADD COLUMN about INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 101,
    name: 'pantry food is kept in a place, the same places things use',
    statements: [
      // Nothing kept is changed or removed. The old location (fridge, freezer, pantry, spices, other) stays as it was; the move into places is done in code the first time the pantry is used.
      `ALTER TABLE pantry ADD COLUMN place_id INTEGER REFERENCES places(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 102,
    name: 'recipe stars and nutrition, a person\'s own meal names, any-time and leftover meals, prep steps without a reminder, and names offered while typing',
    statements: [
      // Nothing kept is changed, filled in or removed. rating is 0.5 to 5 in half steps; null is no rating.
      `ALTER TABLE recipes ADD COLUMN rating REAL`,
      `ALTER TABLE recipes ADD COLUMN nutrition TEXT`,
      // A person's own meal names ("Meal prep"), kept beside the four built-in meals, each with a time of day ("HH:MM").
      `CREATE TABLE meal_names (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        eat_time TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, key)
      )`,
      // The old meal column keeps one of the four built-in meals (the one nearest an own name's time; dinner for "any time"), so older code keeps working.
      `ALTER TABLE meal_plan ADD COLUMN meal_name_id INTEGER REFERENCES meal_names(id) ON DELETE SET NULL`,
      `ALTER TABLE meal_plan ADD COLUMN any_time INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE meal_plan ADD COLUMN leftover INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE meal_plan ADD COLUMN note TEXT`,
      // remind = 0: the step shows on the recipe and the week, and no reminder is sent for it.
      `ALTER TABLE prep_steps ADD COLUMN remind INTEGER NOT NULL DEFAULT 1`,
      // Names offered only while typing. They are not foods: nothing uses them until the person picks one.
      `CREATE TABLE food_suggestions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, key)
      )`,
    ],
  },
  {
    number: 103,
    name: 'cooking mode: a person keeps their place in a dish, and a recipe step can say which ingredients it uses',
    statements: [
      // One place per person per recipe, only theirs. `step` counts from 0 over all the recipe's step lines. The checked lists are JSON lists of positions. `client_at` is the time the page sent (in milliseconds), so an older save never replaces a newer one.
      `CREATE TABLE cooking_places (
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        step INTEGER NOT NULL DEFAULT 0,
        servings REAL,
        checked_ingredients TEXT NOT NULL DEFAULT '[]',
        checked_steps TEXT NOT NULL DEFAULT '[]',
        meal_plan_id INTEGER REFERENCES meal_plan(id) ON DELETE SET NULL,
        client_at INTEGER NOT NULL,
        saved_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, recipe_id)
      )`,
      // A person's fix for one step of a recipe: the ingredients it uses and how much, in their own words (JSON). A step is found by its words (`step_key`), so a fix stops applying when the step is reworded.
      `CREATE TABLE cooking_step_fixes (
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        step_key TEXT NOT NULL,
        uses TEXT NOT NULL,
        made_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (recipe_id, step_key)
      )`,
    ],
  },
  {
    number: 104,
    name: 'an AI connection may check off and remove grocery lines, off unless the person checks it',
    statements: [
      `ALTER TABLE ai_connections ADD COLUMN may_tidy_groceries INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 105,
    name: 'a thing can be linked to another thing, such as a charger to the phone it powers',
    statements: [
      // Nothing kept is changed. A link goes from one thing to another with a kind ('powers' for now: the first thing powers the second). Deleting either thing removes the link.
      `CREATE TABLE thing_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        from_thing_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        to_thing_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'powers',
        created_at TEXT NOT NULL,
        UNIQUE (from_thing_id, to_thing_id, kind)
      )`,
      `CREATE INDEX thing_links_to ON thing_links (to_thing_id)`,
    ],
  },
  {
    number: 106,
    name: 'a recipe keeps the days it was cooked, each with a short note',
    statements: [
      // One row each time a recipe is cooked. `auto` is 1 when marking a planned meal cooked made it (and no note was added yet).
      `CREATE TABLE recipe_cooked (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        note TEXT,
        meal_plan_id INTEGER REFERENCES meal_plan(id) ON DELETE SET NULL,
        auto INTEGER NOT NULL DEFAULT 0 CHECK(auto IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_recipe_cooked ON recipe_cooked(recipe_id, day)`,
    ],
  },
  {
    number: 107,
    name: 'pantry food in batches: where each part is, and when it was frozen, opened or thawed',
    statements: [
      // Nothing kept is changed. A food with no batch rows is one batch (the columns on the pantry row). Batch rows exist only while a
      // food is split in two or more: then pantry.quantity is their total, and the pantry row's place and days are those of the first batch.
      `ALTER TABLE pantry ADD COLUMN frozen_on TEXT`,
      `ALTER TABLE pantry ADD COLUMN opened_on TEXT`,
      `ALTER TABLE pantry ADD COLUMN thawed_on TEXT`,
      `CREATE TABLE pantry_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pantry_id INTEGER NOT NULL REFERENCES pantry(id) ON DELETE CASCADE,
        quantity REAL NOT NULL,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        opened_on TEXT,
        expires_on TEXT,
        frozen_on TEXT,
        thawed_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_pantry_batches ON pantry_batches(pantry_id)`,
    ],
  },
  {
    number: 108,
    name: 'the trash: what is deleted waits 30 days and can be brought back',
    statements: [
      // Each entry is a copy of the rows a delete removed (rows, JSON), and of the links it set to NULL (unset, JSON).
      // Only the person who deleted it sees it. trash.ts removes entries older than 30 days.
      `CREATE TABLE trash (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        area TEXT NOT NULL,
        label TEXT NOT NULL,
        root TEXT NOT NULL,
        rows TEXT NOT NULL,
        parts INTEGER NOT NULL DEFAULT 0,
        unset TEXT NOT NULL,
        deleted_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_trash_user ON trash(user_id, deleted_at)`,
    ],
  },
  {
    number: 109,
    name: 'webhooks: a web address told when something changes, signed with its secret, with the last few deliveries',
    statements: [
      `CREATE TABLE webhooks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        secret TEXT NOT NULL,
        areas TEXT NOT NULL,
        whole_house INTEGER NOT NULL DEFAULT 0 CHECK(whole_house IN (0, 1)),
        is_on INTEGER NOT NULL DEFAULT 1 CHECK(is_on IN (0, 1)),
        fails INTEGER NOT NULL DEFAULT 0,
        last_at TEXT,
        last_status TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_webhooks_owner ON webhooks(owner_id)`,
      `CREATE TABLE webhook_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        event TEXT NOT NULL,
        status INTEGER,
        ok INTEGER NOT NULL CHECK(ok IN (0, 1)),
        note TEXT
      )`,
      `CREATE INDEX idx_webhook_deliveries ON webhook_deliveries(hook_id, id)`,
    ],
  },
  {
    number: 110,
    name: 'API keys: a key a person makes for their own scripts and tools, reaching only the parts they check, to read or to change',
    // Like a personal key (53): the key is shown once and never kept, only its SHA-256 hash (key_hash) and last four letters (hint).
    // grants is a JSON object of part -> 'read' | 'change'. A part not in it is refused.
    statements: [
      `CREATE TABLE api_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        hint TEXT NOT NULL,
        grants TEXT NOT NULL,
        is_on INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        last_used_on TEXT
      )`,
      `CREATE INDEX idx_api_keys_owner ON api_keys(owner_id)`,
    ],
  },
  {
    number: 111,
    name: 'webhook reminders: which chore-due and pantry-low messages a webhook was already sent, so each goes once',
    statements: [
      `CREATE TABLE webhook_reminders (
        hook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
        what TEXT NOT NULL,
        record_id INTEGER NOT NULL,
        mark TEXT NOT NULL,
        PRIMARY KEY (hook_id, what, record_id)
      )`,
    ],
  },
  {
    number: 112,
    name: 'leftovers: cooked food kept for a few days, that can go on the meal plan and count as a pantry food',
    statements: [
      `CREATE TABLE leftovers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
        portions REAL,
        made_on TEXT NOT NULL,
        eat_by TEXT NOT NULL,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        pantry_id INTEGER REFERENCES pantry(id) ON DELETE SET NULL,
        as_food INTEGER NOT NULL DEFAULT 0,
        food_quantity REAL,
        food_unit TEXT,
        closed_on TEXT,
        outcome TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_leftovers_owner ON leftovers(owner_id, closed_on, eat_by)`,
      `ALTER TABLE meal_plan ADD COLUMN leftover_id INTEGER REFERENCES leftovers(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 113,
    name: 'shopping in the store: which foods are taxable and which are a treat (kept on the food; on the line when it has no food)',
    statements: [
      `ALTER TABLE ingredients ADD COLUMN taxable INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ingredients ADD COLUMN treat INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE grocery ADD COLUMN taxable INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE grocery ADD COLUMN treat INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 114,
    name: 'the card after a shopping trip: what went into the pantry (marked on the line) and the card kept with the trip until dismissed or the next day',
    statements: [
      `ALTER TABLE grocery ADD COLUMN put_away INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE shopping_trips ADD COLUMN card TEXT`,
      `ALTER TABLE shopping_trips ADD COLUMN card_day TEXT`,
      `ALTER TABLE shopping_trips ADD COLUMN card_off INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 115,
    name: 'the next-trip list: things kept off the grocery list until this trip is done, each with the day its sale ends when that is known',
    statements: [
      `CREATE TABLE next_trip_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        quantity REAL,
        unit TEXT,
        note TEXT,
        sale_until TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_next_trip_owner ON next_trip_items(owner_id)`,
    ],
  },
  {
    number: 116,
    name: 'an AI connection that may add things may also move pantry items to the trash (on unless the person unchecks it)',
    statements: [
      `ALTER TABLE ai_connections ADD COLUMN may_trash_pantry INTEGER NOT NULL DEFAULT 1`,
    ],
  },
  {
    number: 117,
    name: 'the card after a shopping trip keeps each thing that went into the pantry, with a use-by day for it',
    statements: [
      // One row for each grocery line that went into the pantry on a trip, kept because the trip takes the line off the list.
      // `use_by` is the day typed on the trip card; it also goes on the pantry (kitchen.ts datePutAway).
      `CREATE TABLE trip_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL REFERENCES shopping_trips(id) ON DELETE CASCADE,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        use_by TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_trip_items ON trip_items(trip_id)`,
    ],
  },
  {
    number: 118,
    name: 'a price can be a price per pound, kept beside the total for the weight typed',
    statements: [
      // Sold by the pound: the shelf price per pound, in cents. `cents` is still what this weight came to.
      `ALTER TABLE prices ADD COLUMN per_lb_cents INTEGER`,
    ],
  },
  {
    number: 119,
    name: 'a grocery line can have its "You have this" note dismissed',
    statements: [
      // 1 once the person dismissed the note that says the pantry already has this food. The line stays on the list.
      `ALTER TABLE grocery ADD COLUMN home_ok INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 120,
    name: 'a wishlist for each person in the household: gifts spotted in a store, with price, store and the day the sale ends',
    statements: [
      // One row for each wish. The person it is for is an adult who signs in (for_user) or a child without a sign-in (for_member), one of the two.
      // A wish for an adult who signs in is never shown to that adult (wishlist.ts). cents is the price, when known.
      `CREATE TABLE wishlist_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        for_user INTEGER REFERENCES users(id) ON DELETE CASCADE,
        for_member INTEGER REFERENCES household_members(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        cents INTEGER CHECK(cents IS NULL OR cents >= 0),
        store TEXT,
        sale_until TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_wishlist_owner ON wishlist_items(owner_id)`,
      `CREATE INDEX idx_wishlist_for_user ON wishlist_items(for_user)`,
      `CREATE INDEX idx_wishlist_for_member ON wishlist_items(for_member)`,
    ],
  },
  {
    number: 121,
    name: 'the order things are checked off at a store, so the grocery list can learn the order of its aisles',
    statements: [
      // One row each time a grocery line with an aisle is checked off while shopping at a listed store. aisleLearn.ts reads the rows of a store
      // trip by trip, newest first, to work out the order its aisles run in. grocery_id lets an unchecked line take its row back.
      `CREATE TABLE aisle_ticks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        grocery_id INTEGER NOT NULL,
        aisle TEXT NOT NULL,
        checked_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_aisle_ticks_store ON aisle_ticks(owner_id, store_id, checked_at)`,
      `CREATE INDEX idx_aisle_ticks_grocery ON aisle_ticks(grocery_id)`,
    ],
  },
  {
    number: 122,
    name: 'a flag on things and pantry foods saved with a vague scan name, so they can be found and named later',
    statements: [
      // 1 when the person chose "Save, rename later" for a name like "Green box". Giving it a real name clears it.
      `ALTER TABLE items ADD COLUMN needs_name INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ingredients ADD COLUMN needs_name INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 123,
    name: 'go-to stars on recipes: one for the household, one for each person',
    statements: [
      // go_to = 1: a household go-to (recipes are the household's, so one flag serves everyone).
      `ALTER TABLE recipes ADD COLUMN go_to INTEGER NOT NULL DEFAULT 0`,
      // A person's own star: seen only by them.
      `CREATE TABLE recipe_stars (
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        starred_at TEXT NOT NULL,
        PRIMARY KEY (recipe_id, user_id)
      )`,
    ],
  },
  {
    number: 124,
    name: 'wish list items get a link, a note and a got day, and a connection can be allowed to change the wish list',
    statements: [
      // The page where the gift is sold, a few words about it, and the day it was got (NULL: not got yet).
      `ALTER TABLE wishlist_items ADD COLUMN link TEXT`,
      `ALTER TABLE wishlist_items ADD COLUMN note TEXT`,
      `ALTER TABLE wishlist_items ADD COLUMN got_on TEXT`,
      // 1 when the person ticked "It may add to and change the wishlist" for an AI app connection. Off to begin with.
      `ALTER TABLE ai_connections ADD COLUMN may_change_wishlist INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 125,
    name: 'a donate pile for things: places to donate to, and the things marked to go there',
    statements: [
      // A place a person gives things to ("Classy Seconds", "library book sale"), with a note ("back door, closed Sundays"). Names typed before are offered again.
      `CREATE TABLE donate_places (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, name COLLATE NOCASE)
      )`,
      // A thing marked to donate. While dropped_on is empty it stays where it is, in Things and search. "Dropped off" sets dropped_on and
      // dropped_to (the place's name then, so a later rename does not change a receipt list) and the thing leaves Things the way a given-away one does.
      `CREATE TABLE item_donations (
        item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        place_id INTEGER NOT NULL REFERENCES donate_places(id),
        marked_on TEXT NOT NULL,
        dropped_on TEXT,
        dropped_to TEXT
      )`,
      `CREATE INDEX idx_item_donations_place ON item_donations(place_id)`,
    ],
  },
  {
    number: 126,
    name: 'a copy lent out can be with a person in the household',
    statements: [
      // The household member a copy is checked out to (NULL: a name typed for someone outside the house, or not lent).
      // media_copies.lent_to still holds the name, so a list, a reminder or a search that reads it keeps working.
      `ALTER TABLE media_copies ADD COLUMN lent_member INTEGER REFERENCES household_members(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 127,
    name: 'a title can be for grown-ups only',
    statements: [
      // 1: kid sign-ins never see the title or its copies, and a copy of it is never checked out to a kid.
      `ALTER TABLE media ADD COLUMN grown_ups INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 128,
    name: 'SNAP tags: a food can be fixed by hand to count or not count',
    statements: [
      // 'yes' or 'no' when a person fixed the SNAP tag of a food by hand; empty means the usual rule (snap.ts). Nothing else about SNAP is kept per food.
      `ALTER TABLE ingredients ADD COLUMN snap TEXT`,
    ],
  },
  {
    number: 129,
    name: 'kid keys: an API key an adult made to act as a kid records the adult',
    statements: [
      // The adult who made a key for a kid (the key's owner is the kid). Empty for every older key, which acts as today.
      `ALTER TABLE api_keys ADD COLUMN made_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 130,
    name: 'canning and preserving: a log of the batches put up, with where the jars went in the pantry',
    statements: [
      // One row for each batch put up. The jars themselves are pantry food (pantry_id, and pantry_batch_id while the food is kept in parts);
      // how many are left is read from the pantry. seal_state is null (not asked), 'pending' (ask the next morning) or 'done'.
      `CREATE TABLE preserve_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        what TEXT NOT NULL,
        method TEXT NOT NULL,
        source TEXT,
        made_on TEXT NOT NULL,
        count INTEGER NOT NULL,
        unit TEXT NOT NULL DEFAULT 'jar',
        size TEXT,
        note TEXT,
        use_by TEXT,
        place_id INTEGER REFERENCES places(id) ON DELETE SET NULL,
        pantry_id INTEGER REFERENCES pantry(id) ON DELETE SET NULL,
        pantry_batch_id INTEGER,
        seal_state TEXT,
        unsealed INTEGER NOT NULL DEFAULT 0,
        ended_on TEXT,
        next_year TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_preserve_batches_owner ON preserve_batches(owner_id, made_on)`,
    ],
  },
  {
    number: 131,
    name: 'canning and preserving, part 2: jars, lids and rings as things, and a canner or dehydrator linked to a batch',
    statements: [
      // A jar size and the things that count its empty jars, lids and rings. Each is one of the person's things; if the thing goes, the link goes.
      `CREATE TABLE preserve_supplies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        size TEXT NOT NULL,
        jar_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        lid_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        ring_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, size)
      )`,
      // What a batch took from those things, and how many jars and rings have come back as the jars were eaten. A lid does not come back.
      `ALTER TABLE preserve_batches ADD COLUMN supply_size TEXT`,
      `ALTER TABLE preserve_batches ADD COLUMN jar_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL`,
      `ALTER TABLE preserve_batches ADD COLUMN ring_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL`,
      `ALTER TABLE preserve_batches ADD COLUMN jars_taken INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE preserve_batches ADD COLUMN lids_taken INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE preserve_batches ADD COLUMN rings_taken INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE preserve_batches ADD COLUMN jars_back INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE preserve_batches ADD COLUMN rings_back INTEGER NOT NULL DEFAULT 0`,
      // The canner or dehydrator it was made in: one of the person's things.
      `ALTER TABLE preserve_batches ADD COLUMN gear_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL`,
    ],
  },
  {
    number: 132,
    name: 'room map: a small grid on a room, and the boxes each of its spots takes',
    statements: [
      // A room's map is map_cols x map_rows boxes. A spot (a child place) takes map_w x map_h boxes with its top left at map_x, map_y (from 0). Null: no map, or not on it.
      `ALTER TABLE places ADD COLUMN map_cols INTEGER`,
      `ALTER TABLE places ADD COLUMN map_rows INTEGER`,
      `ALTER TABLE places ADD COLUMN map_x INTEGER`,
      `ALTER TABLE places ADD COLUMN map_y INTEGER`,
      `ALTER TABLE places ADD COLUMN map_w INTEGER`,
      `ALTER TABLE places ADD COLUMN map_h INTEGER`,
    ],
  },
  {
    number: 133,
    name: 'allergy label check: the allergens a household watches, its own words and swaps, and the last check of each food',
    statements: [
      // One row for each allergen the household watches (empty means off). `person` is who it is for, as a name, when one was given.
      `CREATE TABLE allergen_watch (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        allergen TEXT NOT NULL,
        person TEXT,
        created_at TEXT NOT NULL
      )`,
      // A word the household added to an allergen's built-in list.
      `CREATE TABLE allergen_words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        allergen TEXT NOT NULL,
        word TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      // A swap the household added or changed for a word. An empty swap means the built-in one was removed.
      `CREATE TABLE allergen_swaps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        allergen TEXT NOT NULL,
        word TEXT NOT NULL,
        swap TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      // The last label check of a food: the day, the watched words found (JSON list of allergen and word) and the text that was checked.
      `ALTER TABLE ingredients ADD COLUMN allergen_checked_on TEXT`,
      `ALTER TABLE ingredients ADD COLUMN allergen_found TEXT`,
      `ALTER TABLE ingredients ADD COLUMN allergen_text TEXT`,
    ],
  },
  {
    number: 134,
    name: 'helpers see only the chores and routines an adult gave them',
    statements: [
      // scoped = 1: the helper sees only what is given to them in this part. 0 (every helper that had the part before): sees all of it
      // until an adult gives them at least one.
      `ALTER TABLE helper_shares ADD COLUMN scoped INTEGER NOT NULL DEFAULT 0`,
      // One row for each chore or routine given to a helper. If the chore, routine or helper goes, the row goes.
      `CREATE TABLE helper_gives (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        helper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chore_id INTEGER REFERENCES upkeep_jobs(id) ON DELETE CASCADE,
        routine_id INTEGER REFERENCES routines(id) ON DELETE CASCADE,
        given_by INTEGER,
        created_at TEXT NOT NULL,
        CHECK((chore_id IS NULL) != (routine_id IS NULL))
      )`,
      `CREATE UNIQUE INDEX idx_helper_gives_chore ON helper_gives(helper_id, chore_id) WHERE chore_id IS NOT NULL`,
      `CREATE UNIQUE INDEX idx_helper_gives_routine ON helper_gives(helper_id, routine_id) WHERE routine_id IS NOT NULL`,
    ],
  },
  {
    number: 135,
    name: 'media shelf: the order of a copy on its shelf',
    statements: [
      // The order of a copy among the others in the same place (1, 2, 3 ...). Null: not put in order yet, so it sits after those that are, by title.
      `ALTER TABLE media_copies ADD COLUMN shelf_order INTEGER`,
    ],
  },
  {
    number: 137,
    name: 'bills and renewals remember the 29th to 31st',
    statements: [
      // The day of the month a bill really falls on when it is the 29th to the 31st, so a short month does not move it to the 28th for good. Null: no day to remember (every job made before).
      `ALTER TABLE upkeep_jobs ADD COLUMN due_day INTEGER CHECK(due_day IS NULL OR (due_day >= 29 AND due_day <= 31))`,
    ],
  },
  {
    number: 138,
    name: 'spending: an entry can be a refund',
    statements: [
      // 1 = money given back (a return or refund): the amount stays above zero, and it counts as spending below zero. 0 (every entry made before): spending, as it was.
      `ALTER TABLE money_entries ADD COLUMN refund INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 139,
    name: 'turning an adult off',
    statements: [
      // When an admin turned this adult off (turnOff.ts). The records stay; every way in is ended, and none is checked as good while this is set.
      `ALTER TABLE users ADD COLUMN turned_off_at TEXT`,
    ],
  },
  {
    number: 140,
    name: 'AI tools: change and remove ticks, and what an AI removed, for the person in charge',
    statements: [
      // "It may change things" and "It may remove things (to the trash)": each off until the person checks it, never implied by another tick.
      `ALTER TABLE ai_connections ADD COLUMN may_edit INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ai_connections ADD COLUMN may_remove INTEGER NOT NULL DEFAULT 0`,
      // One line each time an AI app (or the in-app assistant, after the person's Yes) moved something to the trash: who it was for,
      // which AI, the part of Life Is and how many. What was removed is never named here, so the person in charge sees that it
      // happened, not what someone keeps. The rows themselves wait in that person's own trash.
      `CREATE TABLE ai_removals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        by_name TEXT NOT NULL,
        area TEXT NOT NULL,
        count INTEGER NOT NULL
      )`,
      `CREATE INDEX idx_ai_removals_at ON ai_removals(at)`,
    ],
  },
  {
    number: 141,
    name: 'checking out: due days, and who had each copy',
    statements: [
      // The day a checked out copy is due back. Null: no date, as for what was already out before there were dates.
      `ALTER TABLE media_copies ADD COLUMN due_on TEXT`,
      // One turn with a copy: who had it, from when, to when (null while it is still out). `person` is the name as it
      // was; `member_id` names a household member, so a renamed child keeps their turns. The title keeps its turns
      // when a copy is removed.
      `CREATE TABLE media_turns (
        id INTEGER PRIMARY KEY,
        media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
        copy_id INTEGER REFERENCES media_copies(id) ON DELETE SET NULL,
        format TEXT NOT NULL,
        person TEXT NOT NULL,
        member_id INTEGER REFERENCES household_members(id) ON DELETE SET NULL,
        from_day TEXT,
        to_day TEXT,
        due_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_media_turns_media ON media_turns(media_id)`,
      `CREATE INDEX idx_media_turns_copy ON media_turns(copy_id)`,
    ],
  },
  {
    number: 142,
    name: 'steps on a project',
    statements: [
      // The steps of a project, in the order the person put them. `done_on` is the day a step was checked, or null while it is still to do.
      `CREATE TABLE project_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        text TEXT NOT NULL,
        done_on TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_project_steps ON project_steps(project_id, position)`,
    ],
  },
  {
    number: 143,
    name: 'shopping for a real trip: lines for meals, kept lines, and money kept out of the budget',
    statements: [
      // 1 = put on the list by hand (or by an AI) while a planned meal needed that food, so the line can say when no meal needs it anymore.
      // 0 (every line made before): nothing to say. Lines made from the week's meals have from_plan for this.
      `ALTER TABLE grocery ADD COLUMN for_meals INTEGER NOT NULL DEFAULT 0`,
      // The day the person said to keep a line that was flagged (old, or no meal needs it). Null: never asked.
      `ALTER TABLE grocery ADD COLUMN kept_on TEXT`,
      // 1 = kept out of the grocery budget (pet food, a gift). On the line for a line with no food; on the food otherwise, so it holds every time.
      `ALTER TABLE grocery ADD COLUMN off_budget INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ingredients ADD COLUMN off_budget INTEGER NOT NULL DEFAULT 0`,
      // What part of a trip's total was kept out of the grocery budget, in cents. 0 for every trip made before.
      `ALTER TABLE shopping_trips ADD COLUMN outside_cents INTEGER NOT NULL DEFAULT 0`,
    ],
  },
  {
    number: 144,
    name: 'batteries on a thing',
    statements: [
      // The size of battery a thing takes ("AA", "CR2032") and how many; the count is null when it was not said, else 1 or more.
      `ALTER TABLE items ADD COLUMN battery_size TEXT`,
      `ALTER TABLE items ADD COLUMN battery_count INTEGER`,
    ],
  },
  {
    number: 145,
    name: 'nutrition from ingredients: which USDA food, label or recipe each of your foods is, and foods left out of a recipe',
    statements: [
      // The person's own match for one of their foods, used by every recipe: a food in the USDA table that ships with
      // Life Is (nutrition.ts); numbers typed from its label (label, JSON: one serving and its numbers); one of the
      // household's recipes (recipe_id, with how much the whole recipe makes); or none (all empty: "none of these",
      // the food is not counted). Foods with no row use a recipe of the same name, the checked list or a guess.
      // One row per food.
      `CREATE TABLE food_nutrition (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ingredient_id INTEGER NOT NULL UNIQUE REFERENCES ingredients(id) ON DELETE CASCADE,
        usda_id INTEGER,
        recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
        label TEXT,
        makes_quantity REAL,
        makes_unit TEXT,
        updated_at TEXT NOT NULL
      )`,
      // A food left out of one recipe's numbers: frying oil, a brine, a marinade that mostly stays in the bowl.
      `CREATE TABLE recipe_nutrition_skips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
        ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE (recipe_id, ingredient_id)
      )`,
    ],
  },
  {
    number: 146,
    name: 'chores that take turns',
    statements: [
      // The people a chore goes round, in order, as JSON: ["m3", "u5"] (m = a household member, u = a sign-in). Null: no turns.
      // Whose turn it is now is the job's own assigned_member or assigned_to; it moves to the next one only when the chore is done.
      `ALTER TABLE upkeep_jobs ADD COLUMN turns TEXT`,
    ],
  },
  {
    number: 147,
    name: 'job planner: a spec on a project step, the upkeep job a project is done for, and saved job templates',
    statements: [
      // A step's spec, kept beside its words: "25 ft-lb", "5 qt 0W-20", "1/4 in gap". Null: none.
      `ALTER TABLE project_steps ADD COLUMN spec TEXT`,
      // The upkeep job this project does (an oil change on the car). Finishing the job logs it there and sets when it is
      // due again. Null: a project for its own sake. A plain number, not a foreign key, so the upgrade tests can take the
      // column off again; a job that is gone simply reads as none (projects.ts joins it with the owner's own jobs).
      `ALTER TABLE projects ADD COLUMN job_id INTEGER`,
      // A job saved to do again: its steps (JSON: [{ "text", "spec" }]) and what it uses (JSON: [{ "label", "quantity",
      // "unit", "note" }]), by name only, so a template never points at a thing that may be gone.
      `CREATE TABLE project_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        activity TEXT,
        steps TEXT NOT NULL,
        uses TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_project_templates_owner ON project_templates(owner_id)`,
    ],
  },
  {
    number: 148,
    name: 'the house wishlist: what the household wants for the house',
    statements: [
      // Its own table, apart from gift wishes (wishlist_items), so a hidden gift can never show here. `added_by` is who put it
      // on (a kid's go in as the adult's who made their sign-in, `owner_id`). `item_id` is the thing it became once bought.
      // Both are plain numbers: one that is gone simply reads as none.
      `CREATE TABLE house_wishes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        added_by INTEGER NOT NULL,
        label TEXT NOT NULL,
        cents INTEGER,
        store TEXT,
        link TEXT,
        note TEXT,
        bought_on TEXT,
        item_id INTEGER,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_house_wishes_owner ON house_wishes(owner_id)`,
    ],
  },
  {
    number: 149,
    name: "what's new: everyone already here has not seen the first note",
    statements: [
      // No new table: one of the person's settings (whatsNew.ts). A sign-in made after this has none, and so counts as new.
      `INSERT OR IGNORE INTO user_settings (user_id, key, value) SELECT id, 'whats_new', 'before' FROM users`,
    ],
  },
  {
    number: 150,
    name: 'chores that take turns: whose turn each time finished, and since when the turn is theirs',
    statements: [
      // Both are explained at the top of turnKeys.ts. Every time done before this gets '' (settled): it is not known whose turn it was.
      `ALTER TABLE upkeep_jobs ADD COLUMN turn_from TEXT`,
      `ALTER TABLE upkeep_done ADD COLUMN turn_of TEXT DEFAULT ''`,
    ],
  },
  {
    number: 151,
    name: 'day counts: how long since a day, or until one',
    statements: [
      // A name and a day (dayCounters.ts). `just_me` starts at 1: only its maker sees it until they share it. `day_before` is the day
      // it had before "Again today", kept for Undo.
      `CREATE TABLE day_counters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        day TEXT NOT NULL,
        day_before TEXT,
        just_me INTEGER NOT NULL DEFAULT 1 CHECK(just_me IN (0, 1)),
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_day_counters_owner ON day_counters(owner_id)`,
    ],
  },
  {
    number: 152,
    name: 'meters: what the power, water and gas meters at home say',
    statements: [
      // Apart from Upkeep's `readings`, which belong to a car or a job. `unit` is a short key ("kwh", "gal"; meters.ts has the list).
      `CREATE TABLE meters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        unit TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_meters_owner ON meters(owner_id)`,
      // Why a reading is lower than the one before: `restart` is "rolled" (the dial went past its highest number; `top` is one past that
      // number) or "replaced" (a new meter). Null for every other reading. Use is worked out, never kept.
      `CREATE TABLE meter_readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        meter_id INTEGER NOT NULL REFERENCES meters(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        value REAL NOT NULL,
        restart TEXT,
        top REAL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX idx_meter_readings_meter ON meter_readings(meter_id, day)`,
      // The jump in use a person has said they've seen: the day of the newest reading when they said it.
      `CREATE TABLE meter_seen (
        meter_id INTEGER NOT NULL REFERENCES meters(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seen_to TEXT NOT NULL,
        PRIMARY KEY (meter_id, user_id)
      )`,
    ],
  },
  {
    number: 153,
    name: "the owner's manual picked for a thing, from the Internet Archive",
    statements: [
      // One link for each thing: the Archive's own name for the manual (the address is made from it, thingManual.ts) and its title.
      `CREATE TABLE item_manuals (
        item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
        archive_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    number: 154,
    name: 'a home that remembers: a jotting tied to a project, thing, recipe, plan or pet; events that come round every week or month',
    statements: [
      // One answer for a jotting and a thing: tied (1), or "no, don't ask again" (0). The kinds live in different tables, so
      // target_id has no foreign key: every read joins the thing (ties.ts). A tie goes, and comes back, with its jotting.
      `CREATE TABLE jotting_ties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        jotting_id INTEGER NOT NULL REFERENCES jottings(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('project', 'thing', 'recipe', 'plan', 'pet')),
        target_id INTEGER NOT NULL,
        tied INTEGER NOT NULL DEFAULT 1 CHECK(tied IN (0, 1)),
        created_at TEXT NOT NULL,
        UNIQUE(jotting_id, kind, target_id)
      )`,
      `CREATE INDEX idx_jotting_ties_target ON jotting_ties(kind, target_id)`,
      // An event that comes round again: every week, every two weeks, or every month on its day. repeat_until is the last day
      // it may fall on (left empty: it keeps going). A yearly date stays as it was, in the yearly column.
      `ALTER TABLE events ADD COLUMN repeats TEXT CHECK(repeats IS NULL OR repeats IN ('weekly', 'two_weeks', 'monthly'))`,
      `ALTER TABLE events ADD COLUMN repeat_until TEXT`,
    ],
  },
];

export const LATEST =MIGRATIONS[MIGRATIONS.length - 1]!.number;

export async function currentVersion(db: Db): Promise<number> {
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/**
 * Brings the database up to date and returns the version it ends at.
 *
 * `beforeUpgrade` is called before an existing database is changed, so the place Life Is runs can save a
 * copy first (the server copies the file; the app does it its own way).
 */
export async function migrate(db: Db, beforeUpgrade?: (from: number, to: number) => Promise<void>): Promise<number> {
  const version = await currentVersion(db);
  if (version > LATEST) {
    throw new Error(`This database is version ${version}, but this copy of Life Is only knows up to ${LATEST}. ` +
      'Update Life Is, or restore the copy made before the upgrade.');
  }
  const pending = MIGRATIONS.filter((m) => m.number > version);
  if (pending.length === 0) return version;
  if (version > 0 && beforeUpgrade) await beforeUpgrade(version, LATEST);
  for (const migration of pending) {
    await atomic(db, async (tx) => {
      for (const statement of migration.statements) await tx.run(statement);
      await tx.run(`PRAGMA user_version = ${migration.number}`);
    });
  }
  return currentVersion(db);
}
