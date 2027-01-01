import {
    useUniformSizeProvider,
    FullWidthDigits,
    Icon,
    useMissingPrerequisites,
} from "../vanilla/util";
import mod from "mod.json";
import { bindValue, call, trigger, useValue } from "cs2/api";
import { useCssLength } from "cs2/utils";
import { memo, useEffect, useMemo, useState, useCallback } from "react";
import { CityInfo, SaveInfo } from "@/models/SaveData";
import { SaveItem, saveItemClasses } from "@/components/vanilla/SaveItem";
import { LocalizedTimestamp } from "@/components/vanilla/LocalizedTimestamp";
import { SaveListHeader } from "@/components/vanilla/SaveListHeader";
import { DeleteRounded } from "@/components/DeleteRounded";
import * as styles from "./even-better-save-list.module.scss";
import { Button, Tooltip } from "cs2/ui";
import { useLocalization } from "cs2/l10n";
import { VirtualList } from "@/components/vanilla/VirtualList";
import { prerequisitesClasses, saveListClasses } from "@/components/vanilla/cssCollection";

// #region MISC
type CityInfoDict = { [key: string]: CityInfo };
type RowType =
    | { type: "city"; city: CityInfo }
    | { type: "save"; save: SaveInfo; parentCity: string };
type MissingPrerequisitesMap = Map<string, any[]>;

const ORDERING_OPTIONS = [0, 2, 1] as const;
const SORT_TYPES = {
    NAME: 0,
    LAST_MODIFIED: 1,
    POPULATION: 2,
} as const;
// #endregion

// #region Interop
const saveList$ = bindValue<SaveInfo[]>("menu", "saves");
const enabled$ = bindValue<boolean>(mod.id, "enabled");
const altEnabled$ = bindValue<boolean>(mod.id, "altEnabled");

const cityListOrdering$ = bindValue<number>(mod.id, "cityListOrdering");
const setCityListOrdering = (i: number) => trigger(mod.id, "setCityListOrdering", i);
const isCityListOrderingDesc$ = bindValue<boolean>(mod.id, "isCityListOrderingDesc");
const setCityListOrderingDesc = (desc: boolean) => trigger(mod.id, "setCityListOrderingDesc", desc);

const saveListOrdering$ = bindValue<number>(mod.id, "saveListOrdering");
const setSaveListOrdering = (i: number) => trigger(mod.id, "setSaveListOrdering", i);
const isSaveListOrderingDesc$ = bindValue<boolean>(mod.id, "isSaveListOrderingDesc");
const setSaveListOrderingDesc = (desc: boolean) => trigger(mod.id, "setSaveListOrderingDesc", desc);

const deleteSave = (id: string) => trigger("menu", "deleteSave", id);
// #endregion

// #region util
const getTime = (date: string) => new Date(date).getTime();

const createComparator = (ordering: number, isDesc: boolean) => {
    return <
        T extends {
            displayName: string;
            lastModified: string;
            population: number;
        },
    >(
        a: T,
        b: T,
    ): number => {
        let value: number;
        switch (ordering) {
            case SORT_TYPES.NAME:
                value = a.displayName.localeCompare(b.displayName);
                break;
            case SORT_TYPES.LAST_MODIFIED:
                value = getTime(a.lastModified) - getTime(b.lastModified);
                break;
            case SORT_TYPES.POPULATION:
                value = a.population - b.population;
                break;
            default:
                value = 0;
        }
        return isDesc ? -value : value;
    };
};
// #endregion

// #region Hooks
const useCityInfo = (saveList: SaveInfo[]): CityInfoDict => {
    return useMemo(() => {
        const info: CityInfoDict = {};

        for (const save of saveList) {
            const cityName = save.cityName;
            if (!info[cityName]) {
                info[cityName] = {
                    ...save,
                    displayName: cityName,
                };
            } else {
                const city = info[cityName];
                if (save.population > city.population) {
                    city.population = save.population;
                }
                if (getTime(save.lastModified) > getTime(city.lastModified)) {
                    city.lastModified = save.lastModified;
                }
            }
        }

        return info;
    }, [saveList]);
};

const useSortedCityList = (
    saveList: SaveInfo[],
    cityInfo: CityInfoDict,
    ordering: number,
    isDesc: boolean,
): CityInfo[] => {
    return useMemo(() => {
        const cityNames = [...new Set(saveList.map((s) => s.cityName))];
        const cities = cityNames.map((name) => cityInfo[name]);
        const comparator = createComparator(ordering, isDesc);

        return cities.sort(comparator);
    }, [saveList, cityInfo, ordering, isDesc]);
};

const useGroupedSaves = (
    saveList: SaveInfo[],
    ordering: number,
    isDesc: boolean,
): { [cityName: string]: SaveInfo[] } => {
    return useMemo(() => {
        const groups: { [key: string]: SaveInfo[] } = {};
        for (const save of saveList) {
            const cityName = save.cityName;
            if (!groups[cityName]) {
                groups[cityName] = [];
            }
            groups[cityName].push(save);
        }

        const comparator = createComparator(ordering, isDesc);
        for (const cityName in groups) {
            groups[cityName].sort(comparator);
        }

        return groups;
    }, [saveList, ordering, isDesc]);
};

const useFlatList = (
    cityList: CityInfo[],
    citySaveLists: { [cityName: string]: SaveInfo[] },
    expandedCities: Set<string>,
): RowType[] => {
    return useMemo(() => {
        const rows: RowType[] = [];

        for (const city of cityList) {
            rows.push({ type: "city", city });

            if (expandedCities.has(city.cityName)) {
                const saves = citySaveLists[city.cityName] || [];
                for (const save of saves) {
                    rows.push({
                        type: "save",
                        save,
                        parentCity: city.cityName,
                    });
                }
            }
        }

        return rows;
    }, [cityList, citySaveLists, expandedCities]);
};

const useCityInfoWithMissingMap = (
    saveList: SaveInfo[],
    missingPrerequisitesMap: MissingPrerequisitesMap,
): CityInfoDict => {
    return useMemo(() => {
        const info: CityInfoDict = {};

        for (const save of saveList) {
            const cityName = save.cityName;
            const missings = missingPrerequisitesMap.get(save.id) || [];
            if (!info[cityName]) {
                info[cityName] = {
                    ...save,
                    displayName: cityName,
                    missingPrerequisites: [...missings],
                };
            } else {
                const city = info[cityName];
                for (const p of missings) {
                    if (!city.missingPrerequisites?.includes(p)) city.missingPrerequisites?.push(p);
                }
                if (save.population > city.population) {
                    city.population = save.population;
                }
                if (getTime(save.lastModified) > getTime(city.lastModified)) {
                    city.lastModified = save.lastModified;
                }
            }
        }

        return info;
    }, [saveList, missingPrerequisitesMap]);
};

// #endregion

const areSamePrerequisites = (a?: any[], b?: any[]) => {
    if (a === b) return true;
    if (!a || !b) return false;
    if (a.length !== b.length) return false;
    return a.every((value, index) => value === b[index]);
};

const SaveMissingPrerequisitesCollector = memo<{
    save: SaveInfo;
    onChange: (saveId: string, missingPrerequisites: any[]) => void;
}>(({ save, onChange }) => {
    const missingPrerequisites = useMissingPrerequisites(save.contentPrerequisites) as any[];

    useEffect(() => {
        onChange(save.id, missingPrerequisites);
    }, [save.id, missingPrerequisites, onChange]);

    return null;
});

SaveMissingPrerequisitesCollector.displayName = "SaveMissingPrerequisitesCollector";

const CityWarning = memo<{ city: CityInfo }>(({ city }) => {
    const { translate } = useLocalization();
    return (
        <>
            <div>{translate("GameListScreen.TOOLTIP_MISSING_REQUIRED_CONTENT")}</div>
            <div className={prerequisitesClasses.prerequesites}>
                {city.missingPrerequisites!.map((p, i) => {
                    return (
                        <Button
                            className={prerequisitesClasses.prerequesite}
                            key={i}
                            variant="text"
                            disabled
                        >
                            <div className={prerequisitesClasses.bullet}>•</div>
                            <div className={prerequisitesClasses.name} cohinline="cohinline">
                                {translate(`Content.NAME[${p}]`, p)}
                            </div>
                        </Button>
                    );
                })}
            </div>
        </>
    );
});

const CityRow = memo<{
    city: CityInfo;
    isExpanded: boolean;
    onToggle: (cityName: string) => void;
}>(({ city, isExpanded, onToggle }) => {
    const handleClick = useCallback(() => {
        onToggle(city.cityName);
    }, [city.cityName, onToggle]);

    return (
        <button
            className={`${saveItemClasses.item} city-header ${styles.cityRow}`}
            onClick={handleClick}
        >
            <div className={styles.leftSection}>
                <svg
                    className={`${styles.cityArrow} ${
                        saveItemClasses.titleInner
                    } ${isExpanded ? styles.expanded : ""}`}
                    xmlns="http://www.w3.org/2000/svg"
                    version="1.1"
                    viewBox="0 0 32 32"
                >
                    <path d="m4 11 12 12 12-12" />
                </svg>

                {city.missingPrerequisites && city.missingPrerequisites.length > 0 && (
                    <Tooltip tooltip={<CityWarning city={city} />}>
                        <img
                            src="Media/Misc/Warning.svg"
                            alt="warn"
                            className={`${styles.warningIcon} ${saveItemClasses.warningIcon}`}
                        />
                    </Tooltip>
                )}

                <span className={saveItemClasses.titleInner}>{city.cityName}</span>
            </div>

            <div className={styles.rightSection}>
                <div className={`${saveItemClasses.populationValue}`}>{city.population}</div>
                <Icon
                    tinted
                    src="Media/Game/Icons/Citizen.svg"
                    className={`${saveItemClasses.populationIcon}`}
                />
                <FullWidthDigits className={saveItemClasses.date}>
                    <LocalizedTimestamp value={city.lastModified} />
                </FullWidthDigits>
            </div>
        </button>
    );
});

CityRow.displayName = "CityRow";

const SaveRow = memo<{
    save: SaveInfo;
    isSelected: boolean;
    isDeleteMode: boolean;
    onSelect: (saveId: string) => void;
    onDoubleClick: (save: SaveInfo) => void;
}>(({ save, isSelected, isDeleteMode, onSelect, onDoubleClick }) => {
    const handleSelect = useCallback(() => {
        onSelect(save.id);
    }, [save.id, onSelect]);
    const handleDoubleClick = useCallback(() => {
        onDoubleClick(save);
    }, [save, onDoubleClick]);

    const saveItem = (
        <SaveItem
            checkPrerequisites={true}
            save={save}
            selected={isSelected}
            onClick={handleSelect}
            onDoubleClick={handleDoubleClick}
        />
    );

    if (!isDeleteMode) {
        return saveItem;
    }

    return (
        <div className={styles.deleteModeRow}>
            {saveItem}
            <DeleteRounded className={styles.deleteModeIcon} aria-hidden="true" />
        </div>
    );
});

SaveRow.displayName = "SaveRow";

const SortingControls = memo<{
    isDeleteMode: boolean;
    onToggleDeleteMode: () => void;
    cityOrdering: number;
    saveOrdering: number;
    isCityListOrderingDesc: boolean;
    isSaveListOrderingDesc: boolean;
    onCityOrderingChange: (ordering: number) => void;
    onSaveOrderingChange: (ordering: number) => void;
}>(
    ({
        isDeleteMode,
        onToggleDeleteMode,
        cityOrdering,
        saveOrdering,
        isCityListOrderingDesc,
        isSaveListOrderingDesc,
        onCityOrderingChange,
        onSaveOrderingChange,
    }) => {
        const { translate } = useLocalization();
        return (
            <div className={styles.sortingControls}>
                <div className={styles.betterHeader}>
                    <div className={styles.headerLabel}>
                        {translate("EvenBetterSaveList.Sort.CityName", "CityName")}
                    </div>
                    <SaveListHeader
                        className={styles.vanillaHeader}
                        onSelectOrdering={onCityOrderingChange}
                        options={ORDERING_OPTIONS}
                        selectedOrdering={cityOrdering}
                    />
                    <div
                        className={styles.sortButton}
                        onClick={() => onCityOrderingChange(cityOrdering)}
                    >
                        {isCityListOrderingDesc ? (
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="24rem"
                                height="24rem"
                                viewBox="0 0 16 16"
                            >
                                <path
                                    fill="currentColor"
                                    fill-rule="evenodd"
                                    d="M2.22 13.28a.75.75 0 0 0 1.06 0l2-2a.75.75 0 1 0-1.06-1.06l-.72.72V3.25a.75.75 0 0 0-1.5 0v7.69l-.72-.72a.75.75 0 1 0-1.06 1.06zM7 3.25a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5h-7.5A.75.75 0 0 1 7 3.25m.75 4a.75.75 0 0 0 0 1.5h5.5a.75.75 0 0 0 0-1.5zm0 4.75a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 0-1.5z"
                                    clip-rule="evenodd"
                                />
                            </svg>
                        ) : (
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="24rem"
                                height="24rem"
                                viewBox="0 0 16 16"
                            >
                                <path
                                    fill="currentColor"
                                    fill-rule="evenodd"
                                    d="M2.22 13.28a.75.75 0 0 0 1.06 0l2-2a.75.75 0 1 0-1.06-1.06l-.72.72V3.25a.75.75 0 0 0-1.5 0v7.69l-.72-.72a.75.75 0 1 0-1.06 1.06zM7.75 12a.75.75 0 0 0 0 1.5h7.5a.75.75 0 0 0 0-1.5zm0-3.25a.75.75 0 0 1 0-1.5h5.5a.75.75 0 0 1 0 1.5zm0-4.75a.75.75 0 0 1 0-1.5h2.5a.75.75 0 0 1 0 1.5z"
                                    clip-rule="evenodd"
                                />
                            </svg>
                        )}
                    </div>
                </div>
                <div className={styles.betterHeader}>
                    <div className={styles.headerLabel}>
                        {translate("EvenBetterSaveList.Sort.Save", "Save")}
                    </div>
                    <SaveListHeader
                        className={styles.vanillaHeader}
                        onSelectOrdering={onSaveOrderingChange}
                        options={ORDERING_OPTIONS}
                        selectedOrdering={saveOrdering}
                    />
                    <div
                        className={styles.sortButton}
                        onClick={() => onSaveOrderingChange(saveOrdering)}
                    >
                        {isSaveListOrderingDesc ? (
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="24rem"
                                height="24rem"
                                viewBox="0 0 16 16"
                            >
                                <path
                                    fill="currentColor"
                                    fill-rule="evenodd"
                                    d="M2.22 13.28a.75.75 0 0 0 1.06 0l2-2a.75.75 0 1 0-1.06-1.06l-.72.72V3.25a.75.75 0 0 0-1.5 0v7.69l-.72-.72a.75.75 0 1 0-1.06 1.06zM7 3.25a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5h-7.5A.75.75 0 0 1 7 3.25m.75 4a.75.75 0 0 0 0 1.5h5.5a.75.75 0 0 0 0-1.5zm0 4.75a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 0-1.5z"
                                    clip-rule="evenodd"
                                />
                            </svg>
                        ) : (
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="24rem"
                                height="24rem"
                                viewBox="0 0 16 16"
                            >
                                <path
                                    fill="currentColor"
                                    fill-rule="evenodd"
                                    d="M2.22 13.28a.75.75 0 0 0 1.06 0l2-2a.75.75 0 1 0-1.06-1.06l-.72.72V3.25a.75.75 0 0 0-1.5 0v7.69l-.72-.72a.75.75 0 1 0-1.06 1.06zM7.75 12a.75.75 0 0 0 0 1.5h7.5a.75.75 0 0 0 0-1.5zm0-3.25a.75.75 0 0 1 0-1.5h5.5a.75.75 0 0 1 0 1.5zm0-4.75a.75.75 0 0 1 0-1.5h2.5a.75.75 0 0 1 0 1.5z"
                                    clip-rule="evenodd"
                                />
                            </svg>
                        )}
                    </div>
                    <button
                        type="button"
                        className={styles.deleteToggle}
                        aria-label={translate("Common.DELETE") ?? "Delete"}
                        aria-pressed={isDeleteMode}
                        onClick={onToggleDeleteMode}
                    >
                        <DeleteRounded width="24rem" height="24rem" aria-hidden="true" />
                    </button>
                </div>
            </div>
        );
    },
);

SortingControls.displayName = "SortingControls";

const EvenBetterSaveListEnabled = (props: any) => {
    const { onSelectSave, selectedSave, onDoubleClick } = props;
    const saveList = useValue(saveList$);

    const [missingPrerequisitesMap, setMissingPrerequisitesMap] = useState<MissingPrerequisitesMap>(
        () => new Map(),
    );

    const handleMissingPrerequisitesChange = useCallback(
        (saveId: string, missingPrerequisites: any[]) => {
            setMissingPrerequisitesMap((prev) => {
                if (areSamePrerequisites(prev.get(saveId), missingPrerequisites)) {
                    return prev;
                }

                const next = new Map(prev);
                next.set(saveId, missingPrerequisites);
                return next;
            });
        },
        [],
    );

    useEffect(() => {
        setMissingPrerequisitesMap((prev) => {
            const saveIds = new Set(saveList.map((save) => save.id));
            let changed = false;
            const next = new Map(prev);

            for (const saveId of next.keys()) {
                if (!saveIds.has(saveId)) {
                    next.delete(saveId);
                    changed = true;
                }
            }

            return changed ? next : prev;
        });
    }, [saveList]);

    // city
    const cityListOrdering = useValue(cityListOrdering$);
    const isCityListOrderingDesc = useValue(isCityListOrderingDesc$);

    // save
    const saveListOrdering = useValue(saveListOrdering$);
    const isSaveListOrderingDesc = useValue(isSaveListOrderingDesc$);

    // compute
    const cityInfo = useCityInfoWithMissingMap(saveList, missingPrerequisitesMap);

    const cityList = useSortedCityList(
        saveList,
        cityInfo,
        cityListOrdering,
        isCityListOrderingDesc,
    );
    const citySaveLists = useGroupedSaves(saveList, saveListOrdering, isSaveListOrderingDesc);

    // expanded
    const [expandedCities, setExpandedCities] = useState<Set<string>>(new Set());
    // Keep manual activation independent of Alt release and focus changes.
    const altEnabled = useValue(altEnabled$);
    const [deleteSource, setDeleteSource] = useState<"button" | "alt" | null>(null);
    const isDeleteMode = deleteSource === "button" || (altEnabled && deleteSource === "alt");
    const toggleDeleteMode = useCallback(() => {
        setDeleteSource((source) => (source ? null : "button"));
    }, []);

    useEffect(() => {
        if (!altEnabled) return;

        // The game may report the Alt modifier without a matching key name.
        let altHeld = false;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (!altHeld && (event.altKey || event.key === "Alt")) {
                altHeld = true;
                setDeleteSource((source) => source ?? "alt");
            }
        };

        // Release only the mode started by this shortcut.
        const releaseAlt = () => {
            if (!altHeld) return;
            altHeld = false;
            setDeleteSource((source) => (source === "alt" ? null : source));
        };
        const handleKeyUp = (event: KeyboardEvent) => {
            if (!event.altKey || event.key === "Alt") releaseAlt();
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", releaseAlt);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", releaseAlt);
            releaseAlt();
        };
    }, [altEnabled]);

    // expand selected at first
    useEffect(() => {
        if (selectedSave && saveList.length > 0) {
            const currentSave = saveList.find((s) => s.id === selectedSave);
            if (currentSave && !expandedCities.has(currentSave.cityName)) {
                setExpandedCities((prev) => new Set(prev).add(currentSave.cityName));
            }
        }
    }, [selectedSave, saveList]);

    const toggleCity = useCallback((cityName: string) => {
        setExpandedCities((prev) => {
            const next = new Set(prev);
            if (next.has(cityName)) {
                next.delete(cityName);
            } else {
                next.add(cityName);
            }
            return next;
        });
    }, []);

    const handleCityOrderingChange = useCallback(
        (ordering: number) => {
            if (ordering === cityListOrdering) {
                setCityListOrderingDesc(!isCityListOrderingDesc);
            } else {
                setCityListOrdering(ordering);
            }
        },
        [cityListOrdering, isCityListOrderingDesc],
    );

    const handleSaveOrderingChange = useCallback(
        (ordering: number) => {
            if (ordering === saveListOrdering) {
                setSaveListOrderingDesc(!isSaveListOrderingDesc);
            } else {
                setSaveListOrdering(ordering);
            }
        },
        [saveListOrdering, isSaveListOrderingDesc],
    );

    const handleDeleteSave = useCallback((saveId: string) => {
        deleteSave(saveId);
    }, []);

    const flatList = useFlatList(cityList, citySaveLists, expandedCities);

    const sizeProvider = useUniformSizeProvider(
        useCssLength(saveListClasses.itemHeight),
        flatList.length,
        3,
    );

    const renderItem = useCallback(
        (index: number) => {
            const row = flatList[index];

            if (row.type === "city") {
                return (
                    <CityRow
                        key={`city-${row.city.cityName}`}
                        city={row.city}
                        isExpanded={expandedCities.has(row.city.cityName)}
                        onToggle={toggleCity}
                    />
                );
            } else {
                return (
                    <SaveRow
                        key={`save-${row.save.id}`}
                        save={row.save}
                        isSelected={selectedSave === row.save.id}
                        isDeleteMode={isDeleteMode && !row.save.isReadonly}
                        onSelect={
                            isDeleteMode && !row.save.isReadonly ? handleDeleteSave : onSelectSave
                        }
                        onDoubleClick={onDoubleClick}
                    />
                );
            }
        },
        [
            flatList,
            expandedCities,
            toggleCity,
            selectedSave,
            isDeleteMode,
            onSelectSave,
            handleDeleteSave,
            onDoubleClick,
        ],
    );

    return (
        <div className={`${saveListClasses.saveList} ${styles.evenBetter}`}>
            {saveList.map((save) => (
                <SaveMissingPrerequisitesCollector
                    key={save.id}
                    save={save}
                    onChange={handleMissingPrerequisitesChange}
                />
            ))}

            <SortingControls
                isDeleteMode={isDeleteMode}
                onToggleDeleteMode={toggleDeleteMode}
                cityOrdering={cityListOrdering}
                saveOrdering={saveListOrdering}
                isCityListOrderingDesc={isCityListOrderingDesc}
                isSaveListOrderingDesc={isSaveListOrderingDesc}
                onCityOrderingChange={handleCityOrderingChange}
                onSaveOrderingChange={handleSaveOrderingChange}
            />

            <div className={styles.listContainer}>
                <VirtualList
                    direction="vertical"
                    className={saveListClasses.scrollable}
                    sizeProvider={sizeProvider}
                    renderItem={renderItem}
                />
            </div>
        </div>
    );
};

EvenBetterSaveListEnabled.displayName = "EvenBetterSaveListEnabled";

export const EvenBetterSaveList = (Component: any) => {
    const EvenBetterSaveListWrapper = (props: any) => {
        const enabled = useValue(enabled$);

        if (!enabled) {
            const { children, ...otherProps } = props || {};
            return <Component {...otherProps}>{children}</Component>;
        }

        return <EvenBetterSaveListEnabled {...props} />;
    };

    EvenBetterSaveListWrapper.displayName = "EvenBetterSaveListWrapper";

    return EvenBetterSaveListWrapper;
};
