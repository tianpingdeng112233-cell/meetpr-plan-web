import { usePromptDialog } from '../../components/PromptDialog'
import { useCoachToast } from '../workspace/useCoachToast'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CreateCustomExerciseInput } from '../../api/exercises'
import type { Equipment, ExerciseResponse, ExerciseType, LiftFamily, MovementPattern, MuscleGroup } from '../../api/types'
import { ExerciseIndex } from '../plan-editor/exerciseIndex'
import { ApiException } from '../../api/client'
import type { Catalog } from '../plan-editor/mapping'
import {
  EQUIPMENT_LABEL,
  EQUIPMENT_OPTIONS,
  EXERCISE_TYPE_LABEL,
  EXERCISE_TYPE_SHORT_LABEL,
  FAMILY_CATEGORIES,
  LIFT_FAMILY_LABEL,
  MOVEMENT_PATTERN_LABEL,
  MOVEMENT_PATTERN_OPTIONS,
  MUSCLE_LABEL,
  MUSCLE_OPTIONS,
  aliasesForExercise,
  availableMuscleRegions,
  filterExercises,
  guessCatalogFields,
  type CatalogCategory,
  type CatalogRefine,
} from './catalogModel'
import { usePersistentCollapse } from '../workspace/usePersistentCollapse'
import { useGlobalKeyboardHandler } from '../workspace/globalKeyboard'
import { fmt, resolveLocale, S } from '../../i18n/strings'
import { registerReloadBlocker } from '../../reloadSafety'

interface Props {
  exerciseList: ExerciseResponse[]
  catalog: Catalog | null
  index: ExerciseIndex | null
  currentCoachId: string
  onCreateExercise: (input: CreateCustomExerciseInput) => Promise<{ id: string; name: string }>
  onUpdateExercise: (id: string, input: CreateCustomExerciseInput) => Promise<ExerciseResponse>
  onDeleteExercise: (id: string) => Promise<void>
  onUseExercise: (exercise: ExerciseResponse) => void
  commandExerciseId?: string | null
  onCommandExerciseHandled?: () => void
}

const isCustom = (exercise: ExerciseResponse) => exercise.created_by_coach_id != null

type DrawerMode = 'detail' | 'create' | 'edit' | null

export function CatalogPage({
  exerciseList,
  catalog,
  index,
  currentCoachId,
  onCreateExercise,
  onUpdateExercise,
  onDeleteExercise,
  onUseExercise,
  commandExerciseId,
  onCommandExerciseHandled,
}: Props) {
  const { confirm, alert, dialog } = usePromptDialog()
  const [categoriesCollapsed, toggleCategories] = usePersistentCollapse('meetpr:sidebar:catalog')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CatalogCategory>('all')
  const [refine, setRefine] = useState<CatalogRefine>('all')
  const [equipment, setEquipment] = useState<Equipment | 'all'>('all')
  const [sortDirection, setSortDirection] = useState<1 | -1>(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<DrawerMode>(null)
  const [createPrefill, setCreatePrefill] = useState('')
  const [toast, setToast] = useCoachToast(2600)
  const [creating, setCreating] = useState(false)
  const mutationBlockedRef = useRef(false)
  mutationBlockedRef.current = creating

  useEffect(() => registerReloadBlocker(() => mutationBlockedRef.current), [])

  const isOwnedCustom = (exercise: ExerciseResponse) => exercise.created_by_coach_id === currentCoachId
  const displayName = useCallback((exercise: ExerciseResponse) => {
    if (exercise.adopted) return exercise.name
    const entry = catalog?.get(exercise.id)
    return fmt.exerciseName({ name: entry?.name ?? exercise.name, name_en: entry?.nameEn ?? exercise.name_en, custom: isCustom(exercise) })
  }, [catalog])
  const trimmedQuery = query.trim()
  const searchIds = useMemo(() => {
    if (!trimmedQuery) return undefined
    const searchIndex = index ?? new ExerciseIndex(exerciseList)
    return new Set(searchIndex.search(trimmedQuery, exerciseList.length).map((hit) => hit.id))
  }, [exerciseList, index, trimmedQuery])

  const rows = useMemo(() => filterExercises(exerciseList, {
    category,
    refine,
    equipment,
    query: trimmedQuery,
    searchIds,
    isCustom: isOwnedCustom,
  }).sort((a, b) => (catalog?.get(a.id)?.name ?? a.name).localeCompare(catalog?.get(b.id)?.name ?? b.name, 'zh-CN') * sortDirection),
  // Catalog entries only change together with exerciseList in the workspace.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [catalog, category, equipment, exerciseList, refine, searchIds, sortDirection, trimmedQuery])

  const muscleRegions = useMemo(() => availableMuscleRegions(exerciseList), [exerciseList])
  const selected = selectedId ? exerciseList.find((exercise) => exercise.id === selectedId) ?? null : null


  useGlobalKeyboardHandler(({ event }) => {
    if (!drawer || creating || event.key !== 'Escape') return false
    event.preventDefault()
    setDrawer(null)
    return true
  }, 50)

  const facetCount = (nextCategory: CatalogCategory, nextRefine: CatalogRefine) => filterExercises(exerciseList, {
    category: nextCategory,
    refine: nextRefine,
    equipment,
    query: '',
    isCustom: isOwnedCustom,
  }).length

  const chooseCategory = (next: CatalogCategory) => {
    setCategory(next)
    setQuery('')
  }
  const openDetail = useCallback((exercise: ExerciseResponse) => {
    setSelectedId(exercise.id)
    setDrawer('detail')
  }, [])
  useEffect(() => {
    if (!commandExerciseId) return
    const exercise = exerciseList.find((item) => item.id === commandExerciseId)
    if (exercise) openDetail(exercise)
    onCommandExerciseHandled?.()
    // The command id is a one-shot instruction owned by the workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commandExerciseId, exerciseList])
  const openCreate = (prefill = '') => {
    setCreatePrefill(prefill.trim())
    setDrawer('create')
  }
  const closeDrawer = () => { if (creating) return; setDrawer(null) }

  const refineOptions: { id: CatalogRefine; label: string }[] = [
    { id: 'all', label: S.common.all },
    { id: 'main_lift', label: S.common.mainLift },
    { id: 'main_lift_variation', label: S.common.mainLiftVariation },
    { id: 'accessory', label: S.common.accessory },
  ]

  const primaryRows = useMemo(() => rows.filter(exercise => exercise.exercise_type !== 'accessory'), [rows])
  const accessoryRows = useMemo(() => rows.filter(exercise => exercise.exercise_type === 'accessory'), [rows])
  const renderRows = (items: ExerciseResponse[]) => {
    const selectedIndex = drawer === 'detail' ? items.findIndex(item => item.id === selectedId) : -1
    const groups = []
    for (let start = 0; start < items.length; start += GROUP_SIZE) {
      groups.push(<CatalogRows key={start} items={items} start={start} locale={resolveLocale()}
        selectedId={selectedIndex >= start && selectedIndex < start + GROUP_SIZE ? selectedId : null}
        displayName={displayName} openDetail={openDetail} />)
    }
    return groups
  }

  return <main className="data-page catalog-page">
    {dialog}
    <div className="catalog-body">
      <aside className={`catalog-categories${categoriesCollapsed ? ' collapsed' : ''}`} aria-label={S.catalog.exerciseCategories}>
        <header className="catalog-categories-head">
          <span>{S.common.category}</span>
          <button
            type="button"
            className="column-collapse-toggle"
            aria-label={categoriesCollapsed ? S.catalog.expandCategories : S.catalog.collapseCategories}
            aria-expanded={!categoriesCollapsed}
            title={categoriesCollapsed ? S.catalog.expandCategories : S.catalog.collapseCategories}
            onClick={toggleCategories}
          >
            {categoriesCollapsed ? '›' : '‹'}
          </button>
        </header>
        <CategoryButton id="all" label={S.catalog.allExercises} count={facetCount('all', refine)} active={!trimmedQuery && category === 'all'} onChoose={chooseCategory} />
        <CategoryButton id="mine" label={S.catalog.myCustom} count={facetCount('mine', refine)} active={!trimmedQuery && category === 'mine'} onChoose={chooseCategory} />
        <div className="catalog-category-heading">{S.catalog.competitionByLift}</div>
        {FAMILY_CATEGORIES.map((family) => <CategoryButton
          key={family}
          id={family}
          label={`${family === 'squat' ? 'S' : family === 'bench' ? 'B' : 'D'} ${LIFT_FAMILY_LABEL[family]}${S.catalog.familySuffix}`}
          count={facetCount(family, refine)}
          active={!trimmedQuery && category === family}
          onChoose={chooseCategory}
        />)}
        {muscleRegions.map((region) => <div key={region.id}>
          <div className="catalog-category-heading">{region.label}</div>
          {region.muscles.map((muscle) => <CategoryButton
            key={muscle}
            id={muscle}
            label={MUSCLE_LABEL[muscle]}
            count={facetCount(muscle, refine)}
            active={!trimmedQuery && category === muscle}
            onChoose={chooseCategory}
          />)}
        </div>)}
      </aside>

      <section className="catalog-table-area">
        <header className="catalog-toolbar">
          <label className="catalog-search">
            <span className="catalog-search-icon" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                if (event.target.value.trim()) setRefine('all')
              }}
              placeholder={S.catalog.searchPlaceholder}
              aria-label={S.catalog.searchLibrary}
            />
            {query && <button type="button" aria-label={S.catalog.clearSearch} onClick={() => setQuery('')}>✕</button>}
          </label>
          <select
            className={`catalog-equipment-select${equipment !== 'all' ? ' active' : ''}`}
            value={equipment}
            onChange={(event) => setEquipment(event.target.value as Equipment | 'all')}
            aria-label={S.catalog.filterEquipment}
          >
            <option value="all">{S.catalog.allEquipment}</option>
            {EQUIPMENT_OPTIONS.map((item) => <option key={item} value={item}>{S.catalog.equipmentPrefix}{EQUIPMENT_LABEL[item]}</option>)}
          </select>
          <span className="catalog-result-count">{S.catalog.exerciseCount(rows.length)}</span>
          <button type="button" className="catalog-create-button" onClick={() => openCreate()}>{S.catalog.createExercise}</button>
        </header>
        <div className="catalog-refine">
          <span>{S.common.category}</span>
          {refineOptions.map((option) => <button
            type="button"
            key={option.id}
            className={refine === option.id ? 'active' : ''}
            onClick={() => {
              setQuery('')
              setRefine(option.id)
            }}
          >{option.label}<small>{facetCount(category, option.id)}</small></button>)}
        </div>
        <div className="catalog-table" role="table" aria-label={S.catalog.exerciseList}>
          <div className="catalog-table-head" role="row">
            <button
              type="button"
              role="columnheader"
              aria-sort={sortDirection === 1 ? 'ascending' : 'descending'}
              onClick={() => setSortDirection((value) => value === 1 ? -1 : 1)}
            >{S.common.action} <span className="catalog-sort-arrow">{sortDirection === 1 ? '↑' : '↓'}</span></button>
            <span role="columnheader">{S.common.category}</span><span role="columnheader">{S.common.equipment}</span><span role="columnheader">{S.common.muscleGroup}</span>
          </div>
          <div className="catalog-table-wrap" role="rowgroup">
            {rows.length === 0
              ? <div className="catalog-empty">{trimmedQuery
                ? <>{S.catalog.noExerciseNamed(trimmedQuery)}<br /><button type="button" onClick={() => openCreate(trimmedQuery)}>{S.catalog.createNamed(trimmedQuery)}</button></>
                : S.catalog.emptyCategory}</div>
              : !trimmedQuery && category === 'all'
                ? <>
                    {primaryRows.length > 0 && <><GroupRow label={S.catalog.competitionAndVariations} count={primaryRows.length} />{renderRows(primaryRows)}</>}
                    {accessoryRows.length > 0 && <><GroupRow label={S.catalog.accessoryExercises} count={accessoryRows.length} />{renderRows(accessoryRows)}</>}
                  </>
                : renderRows(rows)}
          </div>
        </div>
      </section>
    </div>

    <div className={`catalog-drawer-scrim${drawer ? ' visible' : ''}`} onMouseDown={closeDrawer} />
    {drawer === 'detail' && selected && <ExerciseDetailDrawer
      exercise={selected}
      displayName={displayName(selected)}
      custom={isCustom(selected)}
      owned={isOwnedCustom(selected)}
      onClose={closeDrawer}
      onUse={() => onUseExercise(selected)}
      onEdit={() => setDrawer('edit')}
      onDelete={async () => {
        if (!await confirm(S.catalog.deleteConfirm(displayName(selected)), S.common.delete, { danger: true })) return
        setCreating(true)
        try {
          await onDeleteExercise(selected.id)
          setSelectedId(null)
          setDrawer(null)
          setToast(S.catalog.deletedToast(displayName(selected)))
        } catch (caught) {
          if (caught instanceof ApiException && caught.code === 'EXERCISE_IN_USE') {
            const planCount = typeof caught.details.plan_count === 'number' ? caught.details.plan_count : 0
            const logCount = typeof caught.details.log_count === 'number' ? caught.details.log_count : 0
            await alert(S.catalog.exerciseInUse(planCount, logCount))
          } else if (caught instanceof ApiException && caught.code === 'EXERCISE_ADOPTED') {
            await alert(S.catalog.adoptedDelete)
          } else {
            await alert(S.catalog.deleteFailed)
          }
        } finally {
          setCreating(false)
        }
      }}
      deleting={creating}
    />}
    {drawer === 'create' && <CreateExerciseDrawer
      key={createPrefill}
      initialName={createPrefill}
      index={index}
      exerciseList={exerciseList}
      onClose={closeDrawer}
      onSelectExisting={(exercise) => {
        setSelectedId(exercise.id)
        setDrawer('detail')
      }}
      onCreate={async (input) => {
        setCreating(true)
        try {
          const created = await onCreateExercise(input)
          setCategory('mine')
          setRefine('all')
          setQuery('')
          setSelectedId(created.id)
          setDrawer('detail')
          setToast(S.catalog.createdToast(created.name))
        } finally {
          setCreating(false)
        }
      }}
    />}
    {drawer === 'edit' && selected && <CreateExerciseDrawer
      key={`edit-${selected.id}`}
      initialName={selected.name}
      exercise={selected}
      index={index}
      exerciseList={exerciseList}
      onClose={() => setDrawer('detail')}
      onSelectExisting={(exercise) => {
        setSelectedId(exercise.id)
        setDrawer('detail')
      }}
      onCreate={async (input) => {
        setCreating(true)
        try {
          const updated = await onUpdateExercise(selected.id, input)
          setSelectedId(updated.id)
          setDrawer('detail')
          setToast(S.catalog.updatedToast(updated.name))
        } finally {
          setCreating(false)
        }
      }}
    />}
    {toast && <div className="coach-toast" role="status">{toast}</div>}
  </main>
}

function CategoryButton({ id, label, count, active, onChoose }: {
  id: CatalogCategory
  label: string
  count: number
  active: boolean
  onChoose: (category: CatalogCategory) => void
}) {
  return <button type="button" className={`catalog-category${active ? ' active' : ''}`} aria-pressed={active} onClick={() => onChoose(id)}>
    <span>{label}</span><small>{count}</small>
  </button>
}

// Keep every row in the tab order and browser search, but let the browser
// defer offscreen layout. The initial height estimate matches .catalog-row.
const GROUP_SIZE = 32
const CatalogRows = memo(function CatalogRows({ items, start, locale, selectedId, displayName, openDetail }: {
  items: ExerciseResponse[]
  start: number
  locale: ReturnType<typeof resolveLocale>
  selectedId: string | null
  displayName: (exercise: ExerciseResponse) => string
  openDetail: (exercise: ExerciseResponse) => void
}) {
  const renderRow = (exercise: ExerciseResponse) => {
    const custom = isCustom(exercise)
    const primaryMuscle = exercise.muscle_groups[0]
    const open = () => openDetail(exercise)
    return <div
      key={exercise.id}
      className={`roster-row catalog-row${selectedId === exercise.id ? ' selected' : ''}`}
      role="row"
      tabIndex={0}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        open()
      }}
    >
      <div className="catalog-name-cell" role="cell">
        <div className="catalog-name">
          {displayName(exercise)}
          {exercise.is_competition_lift && <span className="catalog-competition-badge" title={S.catalog.competitionExercise}>{S.catalog.competitionBadge}</span>}
          {custom && <span className="catalog-tag mine">{S.catalog.customBadge}</span>}
        </div>
        <div className="catalog-name-en">{locale !== 'en' ? exercise.name_en || '—' : '—'}</div>
      </div>
      <div role="cell"><span className={`catalog-tag ${exercise.exercise_type}`}>{EXERCISE_TYPE_SHORT_LABEL[exercise.exercise_type]}</span></div>
      <div className="catalog-muted" role="cell">{exercise.equipment.length ? exercise.equipment.map((item) => EQUIPMENT_LABEL[item]).join(' · ') : '—'}</div>
      <div role="cell">{primaryMuscle
        ? <span className="catalog-meta-tag primary">{MUSCLE_LABEL[primaryMuscle]}</span>
        : <span className="catalog-muted">—</span>}</div>
    </div>
  }

  const group = items.slice(start, start + GROUP_SIZE)
  return <div role="presentation" style={{ contentVisibility: 'auto', containIntrinsicBlockSize: `auto ${group.length * 55}px` }}>
    {group.map(renderRow)}
  </div>
})

function GroupRow({ label, count }: { label: string; count: number }) {
  return <div className="catalog-group-row" role="row"><span role="cell">{label} · {count}</span></div>
}

function MetaTags<T extends string>({ values, labels, primary = false }: { values: T[]; labels: Record<T, string>; primary?: boolean }) {
  if (values.length === 0) return <span className="catalog-muted">{S.common.nonePlain}</span>
  return <>{values.map((value, index) => <span key={value} className={`catalog-meta-tag${primary && index === 0 ? ' primary' : ''}`}>{labels[value]}</span>)}</>
}

function ExerciseDetailDrawer({ exercise, displayName, custom, owned, deleting, onClose, onUse, onEdit, onDelete }: {
  exercise: ExerciseResponse
  displayName: string
  custom: boolean
  owned: boolean
  deleting: boolean
  onClose: () => void
  onUse: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const aliases = aliasesForExercise(exercise)
  const primaryMuscle = exercise.muscle_groups[0]
  const synergists = exercise.muscle_groups.slice(1)
  return <aside className="writing-panel catalog-drawer" role="dialog" aria-label={S.catalog.detailsAria(displayName)}>
    <header className="catalog-drawer-header">
      <div><h2>{displayName}</h2>{resolveLocale() !== 'en' && exercise.name_en && <small>{exercise.name_en}</small>}</div>
      <button type="button" aria-label={S.catalog.closeDetails} onClick={onClose}>✕</button>
      <div className="catalog-drawer-badges">
        <span className={`catalog-tag ${exercise.exercise_type}`}>{EXERCISE_TYPE_LABEL[exercise.exercise_type]}</span>
        {exercise.main_lift_family && <span className="catalog-tag neutral">{LIFT_FAMILY_LABEL[exercise.main_lift_family]}{S.catalog.familySuffix}</span>}
        {exercise.is_competition_lift && <span className="catalog-tag main_lift">{S.catalog.competitionExercise}</span>}
        {custom && <span className="catalog-tag mine">{S.catalog.customBadge}</span>}
      </div>
    </header>
    <div className="catalog-drawer-body">
      <dl className="catalog-fields">
        <div><dt>{S.catalog.exerciseCategories}</dt><dd>{EXERCISE_TYPE_LABEL[exercise.exercise_type]}</dd></div>
        <div><dt>{S.common.mainLift}{S.catalog.familySuffix}</dt><dd>{exercise.main_lift_family ? LIFT_FAMILY_LABEL[exercise.main_lift_family] : S.catalog.genericAccessory}</dd></div>
        <div><dt>{S.catalog.movementPattern}</dt><dd><MetaTags values={exercise.movement_pattern} labels={MOVEMENT_PATTERN_LABEL} /></dd></div>
        <div><dt>{S.common.equipment}</dt><dd><MetaTags values={exercise.equipment} labels={EQUIPMENT_LABEL} /></dd></div>
        <div><dt>{S.catalog.primaryMuscle}</dt><dd>{primaryMuscle ? <span className="catalog-meta-tag primary">{MUSCLE_LABEL[primaryMuscle]}</span> : <span className="catalog-muted">{S.common.nonePlain}</span>}</dd></div>
        <div><dt>{S.catalog.synergistMuscles}</dt><dd><MetaTags values={synergists} labels={MUSCLE_LABEL} /></dd></div>
        <div><dt>{S.catalog.aliases}</dt><dd>{aliases.length ? aliases.map((alias) => <span key={alias} className="catalog-meta-tag">{fmt.exerciseName({ name: alias, custom: false })}</span>) : <span className="catalog-muted">{S.common.nonePlain}</span>}</dd></div>
      </dl>
      <div className="catalog-drawer-note">{exercise.adopted ? S.catalog.adoptedNote : owned
        ? <><b>{S.catalog.myCustomExercise}</b>{S.catalog.customAvailable}</>
        : custom ? S.catalog.otherCustomManaged : S.catalog.systemManaged}</div>
    </div>
    <footer className="catalog-drawer-footer">{owned
      ? <>{!exercise.adopted && <button type="button" className="catalog-ghost-action" disabled={deleting} onClick={onDelete}>{S.catalog.deleteExercise}</button>}<button type="button" className="catalog-white-action" disabled={deleting} onClick={onEdit}>{S.catalog.editExercise}</button></>
      : <button type="button" className="catalog-white-action" onClick={onUse}>{S.catalog.useInPlan}</button>}</footer>
  </aside>
}

interface CreateDraft {
  name: string
  nameEn: string
  /** Kept verbatim from the original on edit; `main_lift` has no chip and is only sent if the coach changes it. */
  exerciseType: ExerciseType
  mainLiftFamily: LiftFamily
  primaryMuscle: MuscleGroup | null
  synergists: MuscleGroup[]
  equipment: Equipment[]
  movementPattern: MovementPattern
}

function initialCreateDraft(initialName: string, exercise?: ExerciseResponse): CreateDraft {
  if (exercise) return {
    name: exercise.name,
    nameEn: exercise.name_en ?? '',
    exerciseType: exercise.exercise_type,
    mainLiftFamily: exercise.main_lift_family ?? 'squat',
    primaryMuscle: exercise.muscle_groups[0] ?? null,
    synergists: exercise.muscle_groups.slice(1),
    equipment: exercise.equipment,
    movementPattern: exercise.movement_pattern[0] ?? 'other',
  }
  if (!initialName.trim()) return {
    name: '', nameEn: '', exerciseType: 'accessory', mainLiftFamily: 'squat',
    primaryMuscle: null, synergists: [], equipment: [], movementPattern: 'other',
  }
  const guessed = guessCatalogFields(initialName)
  return {
    name: initialName, nameEn: '', exerciseType: 'accessory', mainLiftFamily: 'squat',
    primaryMuscle: guessed.primaryMuscle, synergists: [], equipment: [guessed.equipment], movementPattern: guessed.movementPattern,
  }
}

function CreateExerciseDrawer({ initialName, exercise, index, exerciseList, onClose, onCreate, onSelectExisting }: {
  initialName: string
  exercise?: ExerciseResponse
  index: ExerciseIndex | null
  exerciseList: ExerciseResponse[]
  onClose: () => void
  onCreate: (input: CreateCustomExerciseInput) => Promise<void>
  onSelectExisting: (exercise: ExerciseResponse) => void
}) {
  const [draft, setDraft] = useState<CreateDraft>(() => initialCreateDraft(initialName, exercise))
  const [autoGuess, setAutoGuess] = useState(!exercise)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => registerReloadBlocker(() => true), [])
  const candidates = useMemo(() => {
    if (exercise || !draft.name.trim()) return []
    const searchIndex = index ?? new ExerciseIndex(exerciseList)
    return searchIndex.search(draft.name, 5)
      .map((hit) => exerciseList.find((item) => item.id === hit.id))
      .filter((item): item is ExerciseResponse => item != null)
  }, [draft.name, exercise, exerciseList, index])

  const updateName = (name: string) => {
    if (!autoGuess || !name.trim()) {
      setDraft((current) => ({ ...current, name }))
      return
    }
    const guessed = guessCatalogFields(name)
    setDraft((current) => ({
      ...current,
      name,
      primaryMuscle: guessed.primaryMuscle,
      synergists: current.synergists.filter((muscle) => muscle !== guessed.primaryMuscle),
      equipment: [guessed.equipment],
      movementPattern: guessed.movementPattern,
    }))
  }
  const choosePrimary = (primaryMuscle: MuscleGroup) => {
    setAutoGuess(false)
    setDraft((current) => ({
      ...current,
      primaryMuscle,
      synergists: current.synergists.filter((muscle) => muscle !== primaryMuscle),
    }))
  }
  const toggleSynergist = (muscle: MuscleGroup) => {
    if (muscle === draft.primaryMuscle) return
    setDraft((current) => ({
      ...current,
      synergists: current.synergists.includes(muscle)
        ? current.synergists.filter((item) => item !== muscle)
        : [...current.synergists, muscle],
    }))
  }
  const toggleEquipment = (item: Equipment) => {
    setAutoGuess(false)
    setDraft((current) => ({
      ...current,
      equipment: current.equipment.includes(item)
        ? current.equipment.filter((value) => value !== item)
        : [...current.equipment, item],
    }))
  }
  const canSubmit = draft.name.trim().length > 0 && (exercise?.adopted || draft.primaryMuscle != null) && !saving

  return <aside className="writing-panel catalog-drawer" role="dialog" aria-label={exercise ? S.catalog.editExercise : S.catalog.newExercise}>
    <header className="catalog-drawer-header">
      <div><h2>{exercise ? S.catalog.editExercise : S.catalog.newExercise}</h2><small>{exercise?.adopted ? S.catalog.adoptedNote : S.catalog.customSubtitle}</small></div>
      <button type="button" aria-label={S.catalog.closeCreate} disabled={saving} onClick={onClose}>✕</button>
    </header>
    <form
      className="catalog-create-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!canSubmit) return
        setSaving(true)
        setError('')
        void onCreate(exercise?.adopted ? { name: draft.name.trim() } : {
          name: draft.name.trim(),
          nameEn: draft.nameEn.trim() || null,
          exerciseType: draft.exerciseType === 'main_lift' ? undefined : draft.exerciseType,
          mainLiftFamily: draft.exerciseType === 'main_lift_variation' ? draft.mainLiftFamily : undefined,
          muscleGroups: [draft.primaryMuscle!, ...draft.synergists],
          equipmentList: draft.equipment,
          movementPattern: draft.movementPattern,
        }).catch((caught) => {
          setError(caught instanceof ApiException && caught.code === 'EXERCISE_ADOPTED_ATTRIBUTES_LOCKED' ? S.catalog.adoptedLocked : exercise ? S.catalog.updateFailed : S.catalog.createFailed)
          setSaving(false)
        })
      }}
    >
      <label className="catalog-form-field"><span>{S.catalog.exerciseName}</span><input autoFocus type="text" value={draft.name} onChange={(event) => updateName(event.target.value)} placeholder={S.catalog.exampleSmithLunge} /></label>
      {exercise?.adopted ? <dl className="catalog-fields">
        <div><dt>{S.catalog.englishName}</dt><dd>{exercise.name_en || S.common.nonePlain}</dd></div>
        <div><dt>{S.catalog.exerciseCategories}</dt><dd>{EXERCISE_TYPE_LABEL[exercise.exercise_type]}</dd></div>
        <div><dt>{S.catalog.belongsToMainLift}</dt><dd>{exercise.main_lift_family ? LIFT_FAMILY_LABEL[exercise.main_lift_family] : S.catalog.genericAccessory}</dd></div>
        {exercise.is_competition_lift && <div><dt>{S.catalog.competitionExercise}</dt><dd>✓</dd></div>}
        <div><dt>{S.common.muscleGroup}</dt><dd><MetaTags values={exercise.muscle_groups} labels={MUSCLE_LABEL}/></dd></div>
        <div><dt>{S.common.equipment}</dt><dd><MetaTags values={exercise.equipment} labels={EQUIPMENT_LABEL}/></dd></div>
        <div><dt>{S.catalog.movementPattern}</dt><dd><MetaTags values={exercise.movement_pattern} labels={MOVEMENT_PATTERN_LABEL}/></dd></div>
      </dl> : <>
      <label className="catalog-form-field"><span>{S.catalog.englishName} <small>{S.catalog.optional}</small></span><input type="text" value={draft.nameEn} maxLength={120} onChange={(event) => setDraft((current) => ({ ...current, nameEn: event.target.value }))} /></label>
      {candidates.length > 0 && <div className="catalog-form-field catalog-existing-candidates">
        <span>{S.catalog.possibleExisting}</span>
        <div>{candidates.map((candidate) => <button key={candidate.id} type="button" onClick={() => onSelectExisting(candidate)}>
          <b>{fmt.exerciseName(candidate)}</b>
          {resolveLocale() !== 'en' && candidate.name_en && <small>{candidate.name_en}</small>}
          <em>{S.catalog.useExisting}</em>
        </button>)}</div>
      </div>}
      <ChipField label={S.catalog.exerciseCategories} hint={S.catalog.singleSelect}>
        <ChoiceChip active={draft.exerciseType === 'accessory'} onClick={() => setDraft((current) => ({ ...current, exerciseType: 'accessory' }))}>{S.common.accessoryItem}</ChoiceChip>
        <ChoiceChip active={draft.exerciseType === 'main_lift_variation'} onClick={() => setDraft((current) => ({ ...current, exerciseType: 'main_lift_variation' }))}>{S.common.mainLiftVariation}</ChoiceChip>
      </ChipField>
      {draft.exerciseType === 'main_lift_variation' && <ChipField label={S.catalog.belongsToMainLift} hint={S.catalog.singleSelect}>
        {FAMILY_CATEGORIES.map((family) => <ChoiceChip key={family} active={draft.mainLiftFamily === family} onClick={() => setDraft((current) => ({ ...current, mainLiftFamily: family }))}>{LIFT_FAMILY_LABEL[family]}</ChoiceChip>)}
      </ChipField>}
      <ChipField label={S.catalog.primaryMuscle} hint={S.catalog.primaryMuscleHint}>
        {MUSCLE_OPTIONS.map((muscle) => <ChoiceChip key={muscle} active={draft.primaryMuscle === muscle} onClick={() => choosePrimary(muscle)}>{MUSCLE_LABEL[muscle]}</ChoiceChip>)}
      </ChipField>
      <ChipField label={S.catalog.synergistMuscles} hint={S.catalog.multiSelect}>
        {MUSCLE_OPTIONS.map((muscle) => <ChoiceChip key={muscle} active={draft.synergists.includes(muscle)} disabled={draft.primaryMuscle === muscle} onClick={() => toggleSynergist(muscle)}>{MUSCLE_LABEL[muscle]}</ChoiceChip>)}
      </ChipField>
      <ChipField label={S.common.equipment} hint={S.catalog.multiSelect}>
        {EQUIPMENT_OPTIONS.map((item) => <ChoiceChip key={item} active={draft.equipment.includes(item)} onClick={() => toggleEquipment(item)}>{EQUIPMENT_LABEL[item]}</ChoiceChip>)}
      </ChipField>
      <ChipField label={S.catalog.movementPattern} hint={S.catalog.singleSelect}>
        {MOVEMENT_PATTERN_OPTIONS.map((pattern) => <ChoiceChip key={pattern} active={draft.movementPattern === pattern} onClick={() => {
          setAutoGuess(false)
          setDraft((current) => ({ ...current, movementPattern: pattern }))
        }}>{MOVEMENT_PATTERN_LABEL[pattern]}</ChoiceChip>)}
      </ChipField>
      </>}
      {error && <div className="catalog-form-error">{error}</div>}
      <footer className="catalog-drawer-footer catalog-create-footer">
        <button type="button" className="catalog-ghost-action" disabled={saving} onClick={onClose}>{S.common.cancel}</button>
        <button type="submit" className="catalog-white-action" disabled={!canSubmit}>{saving ? (exercise ? S.catalog.updating : S.catalog.creating) : (exercise ? S.catalog.update : S.catalog.create)}</button>
      </footer>
    </form>
  </aside>
}

function ChipField({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return <div className="catalog-form-field"><span>{label} <small>{hint}</small></span><div className="catalog-choice-wrap">{children}</div></div>
}

function ChoiceChip({ active, disabled, onClick, children }: { active: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className={`catalog-choice${active ? ' active' : ''}`} disabled={disabled} onClick={onClick}>{children}</button>
}
