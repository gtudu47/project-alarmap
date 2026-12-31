-- Restaurer uniquement un calque vide réellement supprimé par cet utilisateur.
CREATE TABLE deleted_layers (
  id uuid PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  deleted_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deleted_revision integer NOT NULL,
  name text NOT NULL,
  visible boolean NOT NULL,
  opacity double precision NOT NULL,
  position integer NOT NULL CHECK (position >= 0)
);
CREATE INDEX deleted_layers_history_idx ON deleted_layers(world_id, deleted_by, deleted_revision DESC);
