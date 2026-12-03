import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ThumbCard from './ThumbCard.jsx';

function SortableThumb({
  page,
  index,
  pdf,
  selected,
  sortable,
  onToggleSelect,
  renderOverlay,
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: page.id, disabled: !sortable });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
    opacity: isDragging ? 0.75 : 1,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <ThumbCard
        pdf={pdf}
        pageNumber={page.pageNumber}
        src={page.src}
        label={page.label || `Page ${index + 1}`}
        rotation={page.rotation || 0}
        blank={Boolean(page.blank)}
        selected={selected}
        onClick={onToggleSelect ? () => onToggleSelect(page, index) : undefined}
        overlay={renderOverlay ? renderOverlay(page, index) : null}
        dragAttributes={sortable ? attributes : undefined}
        dragListeners={sortable ? listeners : undefined}
      />
    </div>
  );
}

export default function PageGrid({
  pages = [],
  pdf,
  onReorder,
  renderOverlay,
  selectedIds,
  onToggleSelect,
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const sortable = typeof onReorder === 'function';

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !onReorder) return;
    const oldIndex = pages.findIndex((p) => p.id === active.id);
    const newIndex = pages.findIndex((p) => p.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      onReorder(oldIndex, newIndex);
    }
  };

  const grid = (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {pages.map((page, index) => (
        <SortableThumb
          key={page.id}
          page={page}
          index={index}
          pdf={pdf}
          sortable={sortable}
          selected={selectedIds ? selectedIds.has(page.id) : false}
          onToggleSelect={onToggleSelect}
          renderOverlay={renderOverlay}
        />
      ))}
    </div>
  );

  if (!sortable) return grid;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
        {grid}
      </SortableContext>
    </DndContext>
  );
}
