//! Stable indices in an append-only collection. Never recycle within a session.
use std::marker::PhantomData;

/// Different kinds of entity cannot be substituted for one another.
/// ```compile_fail
/// use space_core::entity::Id;
/// enum Ship {}
/// enum Character {}
/// let ship = Id::<Ship>::new(0);
/// let _: Id<Character> = ship;
/// ```
#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub struct Id<T>(usize, PhantomData<T>);

impl<T> Id<T> {
    pub const fn new(index: usize) -> Self {
        Self(index, PhantomData)
    }

    pub fn index(self) -> usize {
        self.0
    }
}
