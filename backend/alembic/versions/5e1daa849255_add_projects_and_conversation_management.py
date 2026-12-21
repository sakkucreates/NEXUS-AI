
"""add projects and conversation management

Revision ID: 5e1daa849255
Revises:
Create Date: 2026-12-18 11:03:18.981786
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '5e1daa849255'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Create Projects table
    op.create_table(
        'projects',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id')
    )

    # Safely update existing conversations table
    with op.batch_alter_table('conversations') as batch_op:
        batch_op.add_column(
            sa.Column('project_id', sa.String(), nullable=True)
        )

        batch_op.add_column(
            sa.Column(
                'is_pinned',
                sa.Boolean(),
                nullable=False,
                server_default=sa.false()
            )
        )

        batch_op.add_column(
            sa.Column(
                'is_closed',
                sa.Boolean(),
                nullable=False,
                server_default=sa.false()
            )
        )

        batch_op.create_foreign_key(
            'fk_conversations_project_id_projects',
            'projects',
            ['project_id'],
            ['id']
        )


def downgrade() -> None:
    # Reverse conversation changes safely
    with op.batch_alter_table('conversations') as batch_op:
        batch_op.drop_constraint(
            'fk_conversations_project_id_projects',
            type_='foreignkey'
        )
        batch_op.drop_column('is_closed')
        batch_op.drop_column('is_pinned')
        batch_op.drop_column('project_id')

    op.drop_table('projects')
