// Expected formula inputs and their domains. Values live in rules.csv.
export const ruleTypes = {
  positiveInt: [
    'tick_ms', 'player_step_ms', 'player_attack_ms', 'drop_lifetime_ms',
    'potion_cooldown_ms', 'return_cast_ms', 'bag_slots',
    'stack_limit', 'experience_duration', 'level_cap', 'xp_base',
    'xp_knee', 'damage_spread', 'regen_ms', 'creation_cap',
    'first_stat_level', 'morph_duration_ms', 'min_step_ms', 'min_attack_ms',
    'combat_caster_range', 'combat_poison_duration', 'combat_poison_interval', 'combat_stun_ms',
    'boss_summon_cooldown', 'boss_cooldown', 'boss_warning_ms',
  ],
  uint: [
    'buff_warning_ms', 'xp_linear', 'xp_quadratic', 'damage_offset',
    'creation_points', 'free_reset_level', 'reset_price', 'soft_first',
    'soft_second', 'safe_mp', 'idle_mp', 'magic_recovery_ms',
    'boss_opening_ms', 'boss_summon_limit', 'boss_slam_range',
  ],
  positive: [
    'experience_multiplier', 'xp_factor', 'soft_mid_divisor', 'soft_high_divisor',
    'growth_divisor', 'resource_factor', 'slow_factor', 'haste_cap',
    'hp_regen_divisor', 'mp_regen_divisor', 'magic_slow_factor', 'combat_crit_multiplier',
    'boss_pattern_power', 'boss_rage_interval',
  ],
  probability: [
    'death_xp_loss', 'default_miss', 'boss_potion_base', 'boss_potion_depth',
    'mob_potion_base', 'mob_potion_depth', 'boss_stone', 'last_boss_stone',
    'mob_stone', 'boss_next_stone', 'mob_next_stone', 'trophy_chance',
    'original_share', 'block_cap', 'mage_block_factor', 'hit_cap',
    'hit_base', 'hit_agility', 'evade_cap', 'evade_base',
    'evade_agility', 'combat_crit_base', 'combat_crit_per_agility', 'combat_crit_cap',
    'combat_spell_crit_base', 'combat_spell_crit_per_magic', 'combat_spell_crit_cap', 'combat_mr_cap',
    'combat_poison_chance', 'combat_poison_hp_fraction', 'combat_stun_chance', 'boss_rage_hp',
    'boss_summon_hp',
  ],
  nonnegative: [
    'attack_growth', 'haste_agility', 'heal_magic', 'combat_caster_armor_factor',
    'boss_slam_radius', 'boss_radius',
  ],
}
