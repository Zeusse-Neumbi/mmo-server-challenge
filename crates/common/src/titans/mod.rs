//! Tides of Titans canonical data loader, pure rules, and frozen wire codec.

pub mod clock;
pub mod data;
pub mod economy;
pub mod fight;
pub mod proto;
pub mod rules;
pub mod tidebook;

#[cfg(test)]
mod data_tests;
#[cfg(test)]
mod fight_tests;
#[cfg(test)]
mod proto_tests;
#[cfg(test)]
mod rules_tests;
#[cfg(test)]
mod tidebook_tests;
