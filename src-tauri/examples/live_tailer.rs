use std::path::PathBuf;
use tokio::sync::mpsc;
use rhystic_tracker::tailer::{FileTailer, TailerEvent};
use rhystic_tracker::parser::{parse_line, ParsedEvent};
use rhystic_tracker::match_assembler::MatchAssembler;
use rhystic_tracker::db::DatabaseManager;

fn redact_str(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= 6 {
        "[REDACTED]".to_string()
    } else {
        let prefix: String = chars[..3].iter().collect();
        let suffix: String = chars[chars.len() - 3..].iter().collect();
        format!("{}...{}", prefix, suffix)
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let db_manager = DatabaseManager::init().await?;
    println!("[LIVE TEST RUNNER] Initialized database: {}", db_manager.db_filename);

    let log_path = rhystic_tracker::tailer::discover_log_path()
        .or_else(|| std::env::args().nth(1).map(PathBuf::from))
        .unwrap_or_default();

    let (tx, mut rx) = mpsc::channel::<TailerEvent>(2000);
    let tailer = FileTailer::new_from_end(log_path, tx);

    tokio::spawn(async move {
        tailer.run().await;
    });

    println!("[LIVE TEST RUNNER] Tailer actively listening strictly from EOF. Ready for live game match!");

    let mut assembler = MatchAssembler::new();

    while let Some(event) = rx.recv().await {
        if let TailerEvent::Line(line) = event {
            match parse_line(&line) {
                ParsedEvent::Auth { screen_name, client_id } => {
                    assembler.set_player_user_id(client_id.clone());
                    println!(
                        "[EVENT 1: AUTH] Authenticated User: screen_name = \"{}\", client_id = \"{}\"",
                        redact_str(&screen_name),
                        redact_str(&client_id)
                    );
                }
                ParsedEvent::MatchCreated { match_id, format_name, assigned_deck_event, reserved_players } => {
                    assembler.start_match(match_id.clone(), format_name.clone(), assigned_deck_event);
                    assembler.update_reserved_players(&reserved_players);
                    println!(
                        "[EVENT 2: MATCH_CREATED] Match ID = \"{}\", Format = \"{}\", Assigned-Deck Event = {}, Player Seat = {}, Opponent = \"{}\"",
                        redact_str(&match_id),
                        format_name,
                        assigned_deck_event,
                        assembler.player_seat_id,
                        redact_str(assembler.active_match.as_ref().and_then(|m| m.opponent_name.as_deref()).unwrap_or("Unknown"))
                    );
                }
                ParsedEvent::DeckSubmitted { deck_name, commander_id, main_deck, deck_id, total_cards } => {
                    assembler.set_deck(deck_name.clone(), deck_id.clone(), commander_id, main_deck);
                    println!(
                        "[EVENT 3: DECK_SUBMITTED] Deck = \"{}\", Deck ID = {:?}, Commander GRPID = {:?}, Total Cards = {}, Legitimate = {}",
                        deck_name,
                        deck_id,
                        commander_id,
                        total_cards,
                        assembler.match_legitimate
                    );
                }
                ParsedEvent::DeckCatalogBatch { decks } => {
                    let count = decks.len();
                    assembler.register_deck_catalog(decks);
                    println!("[EVENT: DECK_CATALOG] Registered {} decks into memory catalog", count);
                }
                ParsedEvent::GameStateUpdates { steps } => {
                    for step in steps {
                        if step.turn_number > 0 {
                            assembler.update_game_state(step.msg_id, step.turn_number, &step.life_by_seat, step.active_seat);
                        } else if !step.life_by_seat.is_empty() {
                            assembler.update_game_state(step.msg_id, assembler.current_turn, &step.life_by_seat, step.active_seat);
                        }
                        for (m_seat, is_mul, num_cards) in step.mulligan_events {
                            assembler.handle_mulligan_decision(m_seat, is_mul, num_cards);
                        }
                        if !step.diff_deleted_ids.is_empty() {
                            assembler.handle_deleted_instances(&step.diff_deleted_ids);
                        }
                        for (ability_id, parent_id) in step.ability_associations {
                            assembler.register_ability_parent(ability_id, parent_id);
                        }
                        for (instance_id, grp_id, owner_seat, zone_id, is_card, is_token, token_name) in step.objects {
                            assembler.process_game_object(instance_id, grp_id, owner_seat, zone_id, is_card, is_token, token_name);
                        }
                        for (ann_id, instance_id, target_id, amount, dtype) in step.damage_events {
                            assembler.process_damage_event(ann_id, instance_id, target_id, amount, dtype);
                        }
                        for (target_id, counter_type, amount) in step.counter_events {
                            assembler.process_counter_event(target_id, counter_type, amount);
                        }
                        for (affector_id, zone_dest, count) in step.draw_events {
                            assembler.process_draw_event(affector_id, zone_dest, count);
                        }
                    }
                }
                ParsedEvent::MulliganEvent { seat_id, is_mulligan, num_cards } => {
                    assembler.handle_mulligan_decision(seat_id, is_mulligan, num_cards);
                }
                ParsedEvent::MatchCompleted { winning_team_id, reason, .. } => {
                    if let Some((record, card_records, turn_event_records, impactful_records)) = assembler.complete_match(winning_team_id, &reason) {
                        println!(
                            "[EVENT 6: MATCH_COMPLETED] Match ID = \"{}\", Result = \"{}\", Reason = \"{}\", Player End Life = {:?}, Opp End Life = {:?}",
                            redact_str(&record.match_id),
                            record.result,
                            reason,
                            record.player_life_end,
                            record.opponent_life_end
                        );
                        let _ = db_manager.upsert_match(&record, &card_records, &turn_event_records, &impactful_records).await;
                        println!("[LIVE TEST RUNNER] Upserted match record into rhystic_dev.db!");
                    }
                }
                ParsedEvent::InventoryUpdate(record) => {
                    println!("[LIVE TEST RUNNER] Inventory Update: Gold={}, Gems={}, Vault={:.1}%", record.gold, record.gems, (record.vault_progress_tenths as f64) / 10.0);
                }
                ParsedEvent::BoosterOpened(booster) => {
                    println!("[LIVE TEST RUNNER] Booster Opened: pack={:?}, cards={:?}, wildcards={:?}", booster.pack_id, booster.cards_added, booster.wildcards);
                }
                ParsedEvent::QuestUpdate { quests, can_swap } => {
                    println!("[LIVE TEST RUNNER] Quests Update: {} quests, can_swap={}", quests.len(), can_swap);
                }
                ParsedEvent::PeriodicRewardsUpdate { daily_reset_timestamp, weekly_reset_timestamp, daily_wins, weekly_wins } => {
                    println!("[LIVE TEST RUNNER] Periodic Rewards: daily={} (wins: {:?}), weekly={} (wins: {:?})", daily_reset_timestamp, daily_wins, weekly_reset_timestamp, weekly_wins);
                }
                ParsedEvent::Compound(events) => {
                    println!("[LIVE TEST RUNNER] Compound event with {} sub-events", events.len());
                }
                ParsedEvent::RankUpdate(rank) => {
                    println!("[LIVE TEST RUNNER] Rank Update: Season={}, Constructed={} Tier {}, Limited={} Tier {}", rank.season_ordinal, rank.constructed_tier, rank.constructed_level, rank.limited_tier, rank.limited_level);
                }
                ParsedEvent::SeasonUpdate(season) => {
                    println!("[LIVE TEST RUNNER] Season Update: Season={}, End={:?}", season.season_ordinal, season.season_end_time);
                }
                ParsedEvent::MasteryPassUpdate(pass) => {
                    println!("[LIVE TEST RUNNER] Mastery Pass: {} (Level {} - {}/{} XP, Orbs: {})", pass.pass_id, pass.current_level, pass.current_xp, pass.xp_per_level, pass.orbs);
                }
                ParsedEvent::ConnectDeck { deck_cards, commander_cards, .. } => {
                    println!("[LIVE TEST RUNNER] ConnectDeck: {} cards, {} commanders", deck_cards.len(), commander_cards.len());
                }
                ParsedEvent::CosmeticsUpdate(update) => {
                    println!("[LIVE TEST RUNNER] Cosmetics: {} owned items", update.items.len());
                }
                ParsedEvent::ArenaAchievementsUpdate(update) => {
                    println!("[LIVE TEST RUNNER] Arena Achievements: {} nodes across {} graphs", update.nodes.len(), update.achievement_sets.len());
                }
                ParsedEvent::Unknown => {}
            }
        }
    }

    Ok(())
}
