CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `ai_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`prompt_id` text NOT NULL,
	`engine` text NOT NULL,
	`locale` text NOT NULL,
	`model` text,
	`surface` text NOT NULL,
	`collector` text NOT NULL,
	`status` text NOT NULL,
	`answered_at` text NOT NULL,
	`hour` text NOT NULL,
	`text` text DEFAULT '' NOT NULL,
	`citations` text DEFAULT '[]' NOT NULL,
	`brands` text DEFAULT '[]' NOT NULL,
	`claims` text DEFAULT '[]' NOT NULL,
	`mentioned` integer DEFAULT false NOT NULL,
	`cited` integer DEFAULT false NOT NULL,
	`competitors` text DEFAULT '[]' NOT NULL,
	`recommended` integer,
	`logged_in` integer,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `ai_prompts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_answers_surface" CHECK("ai_answers"."surface" in ('ui', 'api')),
	CONSTRAINT "ai_answers_collector" CHECK("ai_answers"."collector" in ('agent', 'provider')),
	CONSTRAINT "ai_answers_status" CHECK("ai_answers"."status" in ('ok', 'failed', 'timeout', 'signed_out')),
	CONSTRAINT "ai_answers_cost" CHECK("ai_answers"."cost_usd" >= 0)
);
--> statement-breakpoint
CREATE INDEX `ai_answers_site_at` ON `ai_answers` (`site_id`,`answered_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ai_answers_slot` ON `ai_answers` (`prompt_id`,`engine`,`locale`,`collector`,`hour`);--> statement-breakpoint
CREATE TABLE `ai_crawler_daily` (
	`site_id` text NOT NULL,
	`source_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`bot` text NOT NULL,
	`category` text NOT NULL,
	`requests` integer NOT NULL,
	PRIMARY KEY(`source_id`, `date`, `path`, `bot`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_crawler_daily_category" CHECK("ai_crawler_daily"."category" in ('user', 'index', 'training'))
);
--> statement-breakpoint
CREATE INDEX `ai_crawler_daily_site_path_date` ON `ai_crawler_daily` (`site_id`,`path`,`date`);--> statement-breakpoint
CREATE TABLE `ai_prompts` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`text` text NOT NULL,
	`intent` text NOT NULL,
	`origin` text NOT NULL,
	`source` text DEFAULT 'context' NOT NULL,
	`segment` text,
	`locales` text DEFAULT '[]' NOT NULL,
	`query` text,
	`demand` integer,
	`is_brand` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_prompts_intent" CHECK("ai_prompts"."intent" in ('choose', 'compare', 'alternatives', 'how', 'brand')),
	CONSTRAINT "ai_prompts_origin" CHECK("ai_prompts"."origin" in ('observed', 'generated')),
	CONSTRAINT "ai_prompts_source" CHECK("ai_prompts"."source" in ('gsc', 'context', 'sales', 'support', 'community', 'other')),
	CONSTRAINT "ai_prompts_text" CHECK("ai_prompts"."text" <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_prompts_site_text` ON `ai_prompts` (`site_id`,`text`);--> statement-breakpoint
CREATE TABLE `ai_provider_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`prompt_id` text NOT NULL,
	`engine` text NOT NULL,
	`locale` text NOT NULL,
	`provider_task_id` text NOT NULL,
	`estimate_usd` real NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prompt_id`) REFERENCES `ai_prompts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ai_provider_tasks_status" CHECK("ai_provider_tasks"."status" in ('pending', 'done', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `ai_provider_tasks_status` ON `ai_provider_tasks` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `aio_checks` (
	`site_id` text NOT NULL,
	`query` text NOT NULL,
	`date` text NOT NULL,
	`has_aio` integer NOT NULL,
	`cited` integer NOT NULL,
	`our_url` text,
	`sources` text DEFAULT '[]' NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`site_id`, `query`, `date`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`key` text NOT NULL,
	`kind` text NOT NULL,
	`metric` text,
	`z` real,
	`detail` text NOT NULL,
	`cause` text,
	`sent_at` text NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "alerts_kind" CHECK("alerts"."kind" in ('drop', 'spike', 'source_broken', 'index', 'other'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alerts_site_key` ON `alerts` (`site_id`,`key`);--> statement-breakpoint
CREATE TABLE `analytics_daily` (
	`site_id` text NOT NULL,
	`source_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`users` integer NOT NULL,
	`sessions` integer,
	`engaged_sessions` integer,
	`views` integer,
	`conversions` integer,
	PRIMARY KEY(`source_id`, `date`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analytics_daily_site_path_date` ON `analytics_daily` (`site_id`,`path`,`date`);--> statement-breakpoint
CREATE TABLE `api_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`key_hash` text NOT NULL,
	`start` text NOT NULL,
	`sites` text,
	`scopes` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`last_used_at` text,
	`revoked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_key_hash_unique` ON `api_keys` (`key_hash`);--> statement-breakpoint
CREATE TABLE `backlinks` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`host` text NOT NULL,
	`url` text,
	`rivals` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`note` text,
	`link_url` text,
	`checked_at` text,
	`live` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "backlinks_status" CHECK("backlinks"."status" in ('proposed', 'submitted', 'live', 'skipped', 'rejected'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `backlinks_host` ON `backlinks` (`site_id`,`host`);--> statement-breakpoint
CREATE TABLE `bing_crawl_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`in_index` integer NOT NULL,
	`in_links` integer NOT NULL,
	`crawled_pages` integer NOT NULL,
	`crawl_errors` integer NOT NULL,
	`code_2xx` integer NOT NULL,
	`code_301` integer NOT NULL,
	`code_302` integer NOT NULL,
	`code_4xx` integer NOT NULL,
	`code_5xx` integer NOT NULL,
	`blocked_by_robots` integer NOT NULL,
	`dns_failures` integer NOT NULL,
	`connection_timeout` integer NOT NULL,
	`other_codes` integer NOT NULL,
	`contains_malware` integer NOT NULL,
	PRIMARY KEY(`site_id`, `date`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bing_page_stats` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bing_page_stats_clicks" CHECK(clicks >= 0),
	CONSTRAINT "bing_page_stats_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `bing_query_stats` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`query` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `query`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bing_query_stats_clicks" CHECK(clicks >= 0),
	CONSTRAINT "bing_query_stats_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `bing_site_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	PRIMARY KEY(`site_id`, `date`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bing_site_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "bing_site_daily_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `changes` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`title` text NOT NULL,
	`note` text,
	`paths` text DEFAULT '[]' NOT NULL,
	`kind` text DEFAULT 'other' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`commit` text,
	`pr` integer,
	`pending` integer DEFAULT false NOT NULL,
	`created_by` text,
	`idempotency_key` text,
	`review` text,
	`review_note` text,
	`reviewed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "changes_source" CHECK("changes"."source" in ('manual', 'agent', 'page_watch', 'import', 'deploy')),
	CONSTRAINT "changes_kind" CHECK("changes"."kind" in ('title', 'description', 'h1', 'content', 'internal_links', 'redirect', 'canonical', 'robots', 'schema', 'template', 'other')),
	CONSTRAINT "changes_review" CHECK("changes"."review" is null or "changes"."review" in ('kept', 'reverted', 'iterated'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `changes_idempotency_key_unique` ON `changes` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `changes_site_date` ON `changes` (`site_id`,`date`);--> statement-breakpoint
CREATE TABLE `collect_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source_id` text,
	`kind` text NOT NULL,
	`day` text,
	`status` text NOT NULL,
	`rows` integer,
	`error` text,
	`started_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `collect_runs_source_day` ON `collect_runs` (`source_id`,`day`);--> statement-breakpoint
CREATE TABLE `crux_weekly` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`form_factor` text NOT NULL,
	`period_to` text,
	`lcp_p75` real,
	`lcp_good` real,
	`lcp_ni` real,
	`lcp_poor` real,
	`inp_p75` real,
	`inp_good` real,
	`inp_ni` real,
	`inp_poor` real,
	`cls_p75` real,
	`cls_good` real,
	`cls_ni` real,
	`cls_poor` real,
	PRIMARY KEY(`site_id`, `date`, `path`, `form_factor`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "crux_weekly_form_factor" CHECK("crux_weekly"."form_factor" in ('phone', 'desktop'))
);
--> statement-breakpoint
CREATE TABLE `dashboard_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`dashboard_id` text NOT NULL,
	`site_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`dashboard_id`) REFERENCES `dashboards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dashboard_shares_token_hash_unique` ON `dashboard_shares` (`token_hash`);--> statement-breakpoint
CREATE INDEX `dashboard_shares_dashboard` ON `dashboard_shares` (`dashboard_id`);--> statement-breakpoint
CREATE TABLE `dashboards` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text,
	`title` text NOT NULL,
	`prompt` text,
	`widgets` text DEFAULT '[]' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`kind` text NOT NULL,
	`object_key` text NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`week` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "events_kind" CHECK("events"."kind" in ('alert', 'verdict', 'source_broken', 'approval_needed', 'backfill_done'))
);
--> statement-breakpoint
CREATE INDEX `events_week` ON `events` (`week`);--> statement-breakpoint
CREATE UNIQUE INDEX `events_once` ON `events` (`site_id`,`kind`,`object_key`,`week`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`site` text NOT NULL,
	`kind` text NOT NULL,
	`params` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `evidence_created` ON `evidence` (`created_at`);--> statement-breakpoint
CREATE TABLE `feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`message` text NOT NULL,
	`tool` text,
	`call_id` text,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gsc_appearance_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`appearance` text NOT NULL,
	`path` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `appearance`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_appearance_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_appearance_daily_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_breakdown_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`dimension` text NOT NULL,
	`key` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `dimension`, `key`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_breakdown_dimension" CHECK(dimension in ('country', 'device', 'type', 'appearance')),
	CONSTRAINT "gsc_breakdown_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_breakdown_daily_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`query` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real NOT NULL,
	`final` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`site_id`, `date`, `path`, `query`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_daily_impressions" CHECK(impressions >= 0),
	CONSTRAINT "gsc_daily_position" CHECK(position > 0),
	CONSTRAINT "gsc_daily_query" CHECK(query <> '')
);
--> statement-breakpoint
CREATE INDEX `gsc_daily_site_path_date` ON `gsc_daily` (`site_id`,`path`,`date`);--> statement-breakpoint
CREATE INDEX `gsc_daily_site_query_date` ON `gsc_daily` (`site_id`,`query`,`date`);--> statement-breakpoint
CREATE TABLE `gsc_device_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`device` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `path`, `device`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_device_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_device_daily_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_hourly` (
	`site_id` text NOT NULL,
	`hour` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `hour`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_hourly_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_hourly_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_page_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real NOT NULL,
	`final` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`site_id`, `date`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_page_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_page_daily_impressions" CHECK(impressions >= 0),
	CONSTRAINT "gsc_page_daily_position" CHECK(position > 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_site_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real NOT NULL,
	`final` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`site_id`, `date`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_site_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_site_daily_impressions" CHECK(impressions >= 0),
	CONSTRAINT "gsc_site_daily_position" CHECK(position > 0)
);
--> statement-breakpoint
CREATE TABLE `gsc_sitemaps` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`url` text NOT NULL,
	`last_submitted` text,
	`last_downloaded` text,
	`is_pending` integer DEFAULT false NOT NULL,
	`is_index` integer DEFAULT false NOT NULL,
	`errors` integer DEFAULT 0 NOT NULL,
	`warnings` integer DEFAULT 0 NOT NULL,
	`submitted` integer,
	`indexed` integer,
	PRIMARY KEY(`site_id`, `date`, `url`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `gsc_type_daily` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`path` text NOT NULL,
	`query` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	`position` real,
	PRIMARY KEY(`site_id`, `date`, `type`, `path`, `query`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "gsc_type_daily_type" CHECK(type in ('image', 'video')),
	CONSTRAINT "gsc_type_daily_clicks" CHECK(clicks >= 0),
	CONSTRAINT "gsc_type_daily_impressions" CHECK(impressions >= 0)
);
--> statement-breakpoint
CREATE TABLE `index_status` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`verdict` text,
	`coverage_state` text,
	`indexing_state` text,
	`robots_txt_state` text,
	`page_fetch_state` text,
	`last_crawl_time` text,
	`google_canonical` text,
	`user_canonical` text,
	`rich_verdict` text,
	`rich_types` text,
	`rich_issues` text,
	PRIMARY KEY(`site_id`, `date`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `index_status_site_verdict` ON `index_status` (`site_id`,`date`,`verdict`);--> statement-breakpoint
CREATE TABLE `indexnow_pushes` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`urls` text DEFAULT '[]' NOT NULL,
	`held` text,
	`status` integer,
	`error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `indexnow_pushes_site` ON `indexnow_pushes` (`site_id`,`date`);--> statement-breakpoint
CREATE TABLE `install_secrets` (
	`name` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `keyword_demand` (
	`site_id` text NOT NULL,
	`query` text NOT NULL,
	`volume` integer NOT NULL,
	`source` text NOT NULL,
	`recorded_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`site_id`, `query`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "keyword_demand_volume" CHECK(volume >= 0)
);
--> statement-breakpoint
CREATE TABLE `launch_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`rival` text NOT NULL,
	`source` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`date` text NOT NULL,
	`score` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "launch_signals_source" CHECK("launch_signals"."source" in ('product_hunt', 'hacker_news', 'news'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `launch_signals_url` ON `launch_signals` (`site_id`,`url`);--> statement-breakpoint
CREATE TABLE `market_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`cost_usd` real NOT NULL,
	`fetched_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notification_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`target` text,
	`settings` text DEFAULT '{}' NOT NULL,
	`verified_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "channels_kind" CHECK("notification_channels"."kind" in ('email', 'telegram', 'slack', 'webhook'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channels_user_kind` ON `notification_channels` (`user_id`,`kind`);--> statement-breakpoint
CREATE TABLE `oauth_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`redirect_uris` text DEFAULT '[]' NOT NULL,
	`scopes` text DEFAULT '[]' NOT NULL,
	`sites` text,
	`refresh_hash` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`approved_at` text,
	`revoked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_clients_refresh_hash_unique` ON `oauth_clients` (`refresh_hash`);--> statement-breakpoint
CREATE TABLE `oauth_codes` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`challenge` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `oauth_keys` (
	`kid` text PRIMARY KEY NOT NULL,
	`private_jwk` text DEFAULT '{}' NOT NULL,
	`public_jwk` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `page_snapshots` (
	`site_id` text NOT NULL,
	`path` text NOT NULL,
	`snapshot` text NOT NULL,
	`checked_at` text NOT NULL,
	PRIMARY KEY(`site_id`, `path`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `referrer_daily` (
	`site_id` text NOT NULL,
	`source_id` text NOT NULL,
	`date` text NOT NULL,
	`path` text NOT NULL,
	`referrer` text NOT NULL,
	`referrer_group` text NOT NULL,
	`ai_assistant` text,
	`sessions` integer NOT NULL,
	PRIMARY KEY(`source_id`, `date`, `path`, `referrer`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "referrer_daily_group" CHECK("referrer_daily"."referrer_group" in ('google', 'bing', 'yandex', 'duckduckgo', 'ai', 'direct', 'other'))
);
--> statement-breakpoint
CREATE INDEX `referrer_daily_site_date` ON `referrer_daily` (`site_id`,`date`,`referrer_group`);--> statement-breakpoint
CREATE TABLE `rival_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`domain` text NOT NULL,
	`url` text NOT NULL,
	`date` text NOT NULL,
	`field` text NOT NULL,
	`before` text,
	`after` text,
	`source` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rival_changes_field" CHECK("rival_changes"."field" in ('new_page', 'title', 'h1', 'content')),
	CONSTRAINT "rival_changes_source" CHECK("rival_changes"."source" in ('sitemap', 'live', 'wayback'))
);
--> statement-breakpoint
CREATE INDEX `rival_changes_site_date` ON `rival_changes` (`site_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `rival_changes_unique` ON `rival_changes` (`site_id`,`url`,`field`,`date`);--> statement-breakpoint
CREATE TABLE `rival_pages` (
	`site_id` text NOT NULL,
	`domain` text NOT NULL,
	`url` text NOT NULL,
	`first_seen` text NOT NULL,
	`last_seen` text NOT NULL,
	`lastmod` text,
	`title` text,
	`h1` text,
	`text_hash` text,
	`fetched_at` text,
	PRIMARY KEY(`site_id`, `domain`, `url`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rival_pages_first_seen` ON `rival_pages` (`site_id`,`first_seen`);--> statement-breakpoint
CREATE TABLE `rival_ranks` (
	`site_id` text NOT NULL,
	`date` text NOT NULL,
	`query` text NOT NULL,
	`domain` text NOT NULL,
	`url` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`site_id`, `date`, `query`, `domain`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rival_ranks_position" CHECK("rival_ranks"."position" > 0)
);
--> statement-breakpoint
CREATE TABLE `rival_sitemaps` (
	`site_id` text NOT NULL,
	`domain` text NOT NULL,
	`checked_at` text,
	`pages` integer DEFAULT 0 NOT NULL,
	`error` text,
	PRIMARY KEY(`site_id`, `domain`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `runners` (
	`site_id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`token` text,
	`last_dispatch_at` text,
	`last_error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `search_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`service` text NOT NULL,
	`title` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`impact` text
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE TABLE `settings` (
	`name` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_context` (
	`site_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`locked` integer DEFAULT false NOT NULL,
	`updated_by` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`site_id`, `key`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `site_hosts` (
	`site_id` text NOT NULL,
	`host` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`site_id`, `host`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "site_hosts_role" CHECK("site_hosts"."role" in ('seo', 'analytics'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_hosts_host_unique` ON `site_hosts` (`host`);--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`domain` text NOT NULL,
	`display_name` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`repo_hints` text DEFAULT '{}' NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT "sites_status" CHECK("sites"."status" in ('active', 'paused'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sites_domain_unique` ON `sites` (`domain`);--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`kind` text NOT NULL,
	`external_id` text,
	`account_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_success_at` text,
	`last_error` text,
	`meta` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "sources_kind" CHECK("sources"."kind" in ('gsc', 'bing', 'ga4', 'umami', 'cloudflare', 'crux')),
	CONSTRAINT "sources_status" CHECK("sources"."status" in ('pending', 'backfilling', 'ok', 'broken', 'revoked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_site_kind` ON `sources` (`site_id`,`kind`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`site_id` text NOT NULL,
	`title` text NOT NULL,
	`why` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`kind` text NOT NULL,
	`created_by` text NOT NULL,
	`assignee` text,
	`claimed_by` text,
	`claimed_until` text,
	`action` text,
	`lever` text,
	`hypothesis` text,
	`reason` text,
	`until` text,
	`facts` text DEFAULT '[]' NOT NULL,
	`evidence` text DEFAULT '[]' NOT NULL,
	`pages` text DEFAULT '[]' NOT NULL,
	`change_id` text,
	`outcome` text,
	`timeline` text DEFAULT '[]' NOT NULL,
	`key` text,
	`gain` real,
	`expect` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`change_id`) REFERENCES `changes`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tasks_status" CHECK("tasks"."status" in ('new', 'agent', 'blocked', 'snoozed', 'measuring', 'done', 'dismissed')),
	CONSTRAINT "tasks_kind" CHECK("tasks"."kind" in ('drop', 'opportunity', 'source', 'index', 'spend', 'change'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_key_unique` ON `tasks` (`key`);--> statement-breakpoint
CREATE INDEX `tasks_status` ON `tasks` (`status`);--> statement-breakpoint
CREATE INDEX `tasks_site` ON `tasks` (`site_id`);--> statement-breakpoint
CREATE INDEX `tasks_change` ON `tasks` (`change_id`);--> statement-breakpoint
CREATE TABLE `tool_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`tool` text NOT NULL,
	`site` text,
	`summary` text NOT NULL,
	`tokens` integer NOT NULL,
	`ms` integer NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`error` text,
	`code` text,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tool_calls_at` ON `tool_calls` (`at`);--> statement-breakpoint
CREATE TABLE `tracked_queries` (
	`site_id` text NOT NULL,
	`query` text NOT NULL,
	`path` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`site_id`, `query`),
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`appearance` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `verdicts` (
	`id` text PRIMARY KEY NOT NULL,
	`change_id` text NOT NULL,
	`metric` text DEFAULT 'clicks' NOT NULL,
	`window_days` integer DEFAULT 14 NOT NULL,
	`day` integer NOT NULL,
	`before` text DEFAULT '[]' NOT NULL,
	`after` text DEFAULT '[]' NOT NULL,
	`expected` text DEFAULT '[]' NOT NULL,
	`pct` real NOT NULL,
	`z` real NOT NULL,
	`outcome` text NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`change_id`) REFERENCES `changes`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "verdicts_day" CHECK("verdicts"."day" between 0 and "verdicts"."window_days"),
	CONSTRAINT "verdicts_outcome" CHECK("verdicts"."outcome" in ('helped', 'hurt', 'no_effect', 'inconclusive', 'measuring'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `verdicts_change_metric` ON `verdicts` (`change_id`,`metric`,`window_days`);--> statement-breakpoint
CREATE TABLE `verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
