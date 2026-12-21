"""add multi user accounts and sessions

Revision ID: 5db5508f2c58
Revises: 495846b3a30c
Create Date: 2026-12-21 19:23:08.229760

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '5db5508f2c58'
down_revision: Union[str, Sequence[str], None] = '495846b3a30c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'users',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('email', sa.String(), nullable=False),
        sa.Column('display_name', sa.String(), nullable=False),
        sa.Column('password_hash', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_users_email'), 'users', ['email'], unique=True)

    op.create_table(
        'user_sessions',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('user_id', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_user_sessions_user_id'), 'user_sessions', ['user_id'], unique=False)

    with op.batch_alter_table('conversations') as batch_op:
        batch_op.add_column(sa.Column('user_id', sa.String(), nullable=True))
        batch_op.create_index('ix_conversations_user_id', ['user_id'], unique=False)
        batch_op.create_foreign_key(
            'fk_conversations_user_id_users', 'users', ['user_id'], ['id']
        )

    with op.batch_alter_table('projects') as batch_op:
        batch_op.add_column(sa.Column('user_id', sa.String(), nullable=True))
        batch_op.create_index('ix_projects_user_id', ['user_id'], unique=False)
        batch_op.create_foreign_key(
            'fk_projects_user_id_users', 'users', ['user_id'], ['id']
        )

    with op.batch_alter_table('user_settings') as batch_op:
        batch_op.add_column(sa.Column('user_id', sa.String(), nullable=True))
        batch_op.create_index('ix_user_settings_user_id', ['user_id'], unique=True)
        batch_op.create_foreign_key(
            'fk_user_settings_user_id_users', 'users', ['user_id'], ['id']
        )


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('user_settings') as batch_op:
        batch_op.drop_constraint('fk_user_settings_user_id_users', type_='foreignkey')
        batch_op.drop_index('ix_user_settings_user_id')
        batch_op.drop_column('user_id')

    with op.batch_alter_table('projects') as batch_op:
        batch_op.drop_constraint('fk_projects_user_id_users', type_='foreignkey')
        batch_op.drop_index('ix_projects_user_id')
        batch_op.drop_column('user_id')

    with op.batch_alter_table('conversations') as batch_op:
        batch_op.drop_constraint('fk_conversations_user_id_users', type_='foreignkey')
        batch_op.drop_index('ix_conversations_user_id')
        batch_op.drop_column('user_id')

    op.drop_index(op.f('ix_user_sessions_user_id'), table_name='user_sessions')
    op.drop_table('user_sessions')
    op.drop_index(op.f('ix_users_email'), table_name='users')
    op.drop_table('users')
