import { useEffect, useRef, useState } from 'react';
import './App.css';
import logoImg from '../public/logo/logo.jpg';
import cappuccinoImg from './assets/images/cappuccino.svg';
import latteImg from './assets/images/latte.svg';
import hotChocolateImg from './assets/images/hot-chocolate.svg';
import macchiatoImg from './assets/images/macchiato.svg';
import milkPlatterImg from './assets/images/milk-platter.svg';

const API_URL = 'https://coffee-cart-menu.onrender.com';

type MenuItem = {
  name: string;
  description: string;
  price: string;
  imageId: string;
  imageUrl?: string;
  imagePublicId?: string;
  spicy?: boolean;
};

type MenuCategory = {
  id: string;
  title: string;
  items: MenuItem[];
};

const imageMap: Record<string, string> = {
  cappuccino: cappuccinoImg,
  latte: latteImg,
  hotChocolate: hotChocolateImg,
  macchiato: macchiatoImg,
  milkPlatter: milkPlatterImg
};

const defaultItem = (): MenuItem => ({
  name: 'פריט חדש',
  description: 'תיאור חדש',
  price: '0₪',
  imageId: 'cappuccino',
  spicy: false
});

function App() {
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hamburgerOpen, setHamburgerOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSuccess, setLoginSuccess] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [highlightedCategoryId, setHighlightedCategoryId] = useState<string | null>(null);
  const [highlightedItem, setHighlightedItem] = useState<MenuItem | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<number | null>(null);
  const categoryHighlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemHighlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (categoryHighlightTimer.current) clearTimeout(categoryHighlightTimer.current);
    if (itemHighlightTimer.current) clearTimeout(itemHighlightTimer.current);
  }, []);

  const highlightCategory = (categoryId: string) => {
    if (categoryHighlightTimer.current) clearTimeout(categoryHighlightTimer.current);
    setHighlightedCategoryId(categoryId);
    categoryHighlightTimer.current = setTimeout(() => setHighlightedCategoryId(null), 2500);
  };

  const highlightMovedItem = (item: MenuItem) => {
    if (itemHighlightTimer.current) clearTimeout(itemHighlightTimer.current);
    setHighlightedItem(item);
    itemHighlightTimer.current = setTimeout(() => setHighlightedItem(null), 2500);
  };

  useEffect(() => {
    async function loadMenu() {
      try {
        const response = await fetch(`${API_URL}/api/menu`);
        if (!response.ok) {
          throw new Error(`Server responded ${response.status}`);
        }
        const data: MenuCategory[] = await response.json();
        setMenuCategories(data);
      } catch (err) {
        console.error(err);
        setError('לא ניתן לטעון את התפריט כעת. נסו שוב מאוחר יותר.');
      } finally {
        setLoading(false);
      }
    }

    loadMenu();
  }, []);

  const getImage = (item: MenuItem) => {
    if (item.imageUrl?.startsWith('/uploads/')) return `${API_URL}${item.imageUrl}`;
    return item.imageUrl ?? imageMap[item.imageId] ?? cappuccinoImg;
  };

  const uploadItemImage = async (categoryIndex: number, itemIndex: number, file: File) => {
    const formData = new FormData();
    formData.append('image', file);
    const previousImageUrl = menuCategories[categoryIndex]?.items[itemIndex]?.imageUrl;
    const previousImagePublicId = menuCategories[categoryIndex]?.items[itemIndex]?.imagePublicId;
    if (previousImageUrl) {
      formData.append('previousImageUrl', previousImageUrl);
    }
    if (previousImagePublicId) {
      formData.append('previousImagePublicId', previousImagePublicId);
    }

    const response = await fetch(`${API_URL}/api/upload-image`, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || 'Failed to upload image');
    }

    const result = await response.json();
    const imageUrl = result.url;
    const imagePublicId = result.publicId;

    setMenuCategories((current) =>
      current.map((category, idx) => {
        if (idx !== categoryIndex) return category;
        return {
          ...category,
          items: category.items.map((item, itemIdx) =>
            itemIdx === itemIndex ? { ...item, imageUrl, imagePublicId } : item
          )
        };
      })
    );
  };

  const updateCategoryTitle = (index: number, title: string) => {
    setMenuCategories((current) =>
      current.map((category, idx) => (idx === index ? { ...category, title } : category))
    );
  };

  const updateItemField = (categoryIndex: number, itemIndex: number, field: keyof MenuItem, value: string | boolean) => {
    setMenuCategories((current) =>
      current.map((category, idx) => {
        if (idx !== categoryIndex) return category;
        return {
          ...category,
          items: category.items.map((item, itemIdx) =>
            itemIdx === itemIndex ? { ...item, [field]: value } : item
          )
        };
      })
    );
  };

  const toggleItemSpicy = (categoryIndex: number, itemIndex: number) => {
    setMenuCategories((current) =>
      current.map((category, idx) => {
        if (idx !== categoryIndex) return category;
        return {
          ...category,
          items: category.items.map((item, itemIdx) =>
            itemIdx === itemIndex ? { ...item, spicy: !item.spicy } : item
          )
        };
      })
    );
  };

  const moveCategory = (index: number, direction: -1 | 1) => {
    const category = menuCategories[index];
    const nextIndex = index + direction;
    if (!category || nextIndex < 0 || nextIndex >= menuCategories.length) return;
    highlightCategory(category.id);
    setMenuCategories((current) => {
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const copied = [...current];
      [copied[index], copied[nextIndex]] = [copied[nextIndex], copied[index]];
      return copied;
    });
  };

  const moveItem = (categoryIndex: number, itemIndex: number, direction: -1 | 1) => {
    const item = menuCategories[categoryIndex]?.items[itemIndex];
    const nextIndex = itemIndex + direction;
    if (!item || nextIndex < 0 || nextIndex >= menuCategories[categoryIndex].items.length) return;
    highlightMovedItem(item);
    setMenuCategories((current) =>
      current.map((category, idx) => {
        if (idx !== categoryIndex) return category;
        if (nextIndex < 0 || nextIndex >= category.items.length) return category;
        const items = [...category.items];
        [items[itemIndex], items[nextIndex]] = [items[nextIndex], items[itemIndex]];
        return { ...category, items };
      })
    );
  };

  const addCategory = () => {
    setMenuCategories((current) => [
      ...current,
      {
        id: `cat-${Date.now()}`,
        title: 'קטגוריה חדשה',
        items: [defaultItem()]
      }
    ]);
  };

  const addItem = (categoryIndex: number) => {
    setMenuCategories((current) =>
      current.map((category, idx) =>
        idx === categoryIndex
          ? { ...category, items: [...category.items, defaultItem()] }
          : category
      )
    );
  };

  const deleteCategory = (categoryIndex: number) => {
    if (!menuCategories[categoryIndex]) return;
    setCategoryToDelete(categoryIndex);
  };

  const confirmDeleteCategory = () => {
    if (categoryToDelete === null) return;
    setMenuCategories((current) => current.filter((_, index) => index !== categoryToDelete));
    setCategoryToDelete(null);
  };

  const deleteItem = (categoryIndex: number, itemIndex: number) => {
    setMenuCategories((current) =>
      current.map((category, idx) => {
        if (idx !== categoryIndex) return category;
        return {
          ...category,
          items: category.items.filter((_, itemIdx) => itemIdx !== itemIndex)
        };
      })
    );
  };

  const saveMenu = async () => {
    if (!isAdmin) return;
    setSaveStatus('שומר...');

    try {
      const response = await fetch(`${API_URL}/api/menu`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(menuCategories)
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'שגיאת שמירה');
      }

      setSaveStatus('נשמר בהצלחה');
    } catch (err) {
      setSaveStatus(err instanceof Error ? err.message : 'שגיאה בשמירה');
    }
  };

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-logo-frame">
          <img src={logoImg} alt="לוגו עלמיא" className="hero-logo" />
        </div>
        <div className="hero-copy">
          <p className="eyebrow">עגלת קפה עלמיא</p>
          <h1>התפריט שלנו</h1>
          <p className="subtitle">קפה, אוכל טוב ורגעים של מדבר.</p>
        </div>
      </header>

      <div className="hamburger-container">
        <button
          type="button"
          className="hamburger-button"
          aria-label="תפריט מנהל"
          onClick={() => {
            setHamburgerOpen((current) => !current);
            setLoginError(null);
            setLoginSuccess(null);
          }}
        >
          <span />
          <span />
          <span />
        </button>
        {hamburgerOpen && (
          <div className="hamburger-panel">
            {!isAdmin ? (
              <>
                <h3>Login</h3>
                <label>
                  שם משתמש
                  <input
                    type="text"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="admin"
                  />
                </label>
                <label>
                  סיסמה
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="*****"
                  />
                </label>
                <button
                  type="button"
                  className="login-submit"
                  onClick={async () => {
                    setLoginError(null);
                    setLoginSuccess(null);

                    try {
                      const response = await fetch(`${API_URL}/api/admin/login`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ username, password })
                      });

                      const result = await response.json();
                      if (!response.ok) {
                        throw new Error(result.error || 'שגיאת התחברות');
                      }

                      setLoginSuccess(result.message || 'נכנסת בהצלחה');
                      setIsAdmin(true);
                      setHamburgerOpen(false);
                    } catch (err) {
                      setLoginError(err instanceof Error ? err.message : 'שגיאת התחברות');
                    }
                  }}
                >
                  התחבר
                </button>
              </>
            ) : (
              <>
                <h3>Admin mode</h3>
                <button
                  type="button"
                  className="logout-button"
                  onClick={() => {
                    setIsAdmin(false);
                    setLoginSuccess(null);
                    setLoginError(null);
                  }}
                >
                  התנתק
                </button>
              </>
            )}
            {loginError && <p className="error">{loginError}</p>}
            {loginSuccess && <p className="admin-message">{loginSuccess}</p>}
          </div>
        )}
      </div>

      {isAdmin && (
        <section className="admin-toolbar">
          <button type="button" className="admin-action" onClick={addCategory}>
            הוסף קטגוריה
          </button>
          <button type="button" className="admin-action" onClick={saveMenu}>
            שמור שינויים
          </button>
          {saveStatus && <span className="save-status">{saveStatus}</span>}
        </section>
      )}

      <nav className="menu-nav" aria-label="קטגוריות תפריט">
        {menuCategories.map((category) => (
          <a key={category.id} href={`#${category.id}`} className="menu-nav-link">
            {category.title}
          </a>
        ))}
      </nav>

      <main className="menu">
        {loading && <p className="loading">טוען תפריט...</p>}
        {error && <p className="error">{error}</p>}

        {!loading && !error &&
          menuCategories.map((category, categoryIndex) => (
            <section
              key={category.id}
              id={category.id}
              className={`menu-section ${!isAdmin ? 'public-menu-section' : ''} ${highlightedCategoryId === category.id ? 'move-highlight' : ''}`}
            >
              <div className={`category-header ${isAdmin ? 'admin-category-header' : ''}`}>
                {isAdmin && <span className="category-editor-badge">קטגוריה {categoryIndex + 1}</span>}
                {isAdmin ? (
                  <label className="admin-field category-name-field">
                    <span>שם הקטגוריה</span>
                    <input
                      className="category-input"
                      value={category.title}
                      onChange={(event) => updateCategoryTitle(categoryIndex, event.target.value)}
                    />
                  </label>
                ) : (
                  <h2 className="section-title">{category.title}</h2>
                )}
                {isAdmin && (
                  <div className="category-actions">
                    <button className="move-action" type="button" onClick={() => moveCategory(categoryIndex, -1)}>
                      הזז למעלה ↑
                    </button>
                    <button className="move-action" type="button" onClick={() => moveCategory(categoryIndex, 1)}>
                      הזז למטה ↓
                    </button>
                    <button className="add-action" type="button" onClick={() => addItem(categoryIndex)}>
                      + הוסף מוצר
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => deleteCategory(categoryIndex)}
                    >
                      מחק קטגוריה
                    </button>
                  </div>
                )}
              </div>
              <div className="menu-grid">
                {category.items.map((item, itemIndex) => (
                  <article
                    key={`${category.id}-${itemIndex}`}
                    className={`menu-card ${isAdmin ? 'admin-menu-card' : ''} ${highlightedItem === item ? 'move-highlight' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => !isAdmin && setSelectedItem(item)}
                    onKeyDown={(event) => {
                      if (!isAdmin && (event.key === 'Enter' || event.key === ' ')) {
                        setSelectedItem(item);
                      }
                    }}
                  >
                    <div className="image-overlay-container">
                      <img src={getImage(item)} alt={item.name} className="menu-card-image" />
                      {item.spicy && <div className="spicy-badge">🌶 חריף</div>}
                      {isAdmin && (
                        <label className="image-overlay">
                          <div className="overlay-content">
                            <span className="overlay-text">בחר תמונה</span>
                          </div>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (event) => {
                              const file = event.target.files?.[0];
                              if (!file) return;
                              try {
                                await uploadItemImage(categoryIndex, itemIndex, file);
                                event.target.value = '';
                              } catch (err) {
                                console.error(err);
                                setSaveStatus(err instanceof Error ? err.message : 'שגיאה בהעלאת תמונה');
                                event.target.value = '';
                              }
                            }}
                          />
                        </label>
                      )}
                    </div>

                    <div className="menu-card-content">
                      <div className="menu-card-header">
                        {isAdmin ? (
                          <label className="admin-field product-name-field">
                            <span>שם המוצר</span>
                            <input
                              className="edit-input"
                              value={item.name}
                              onChange={(event) => updateItemField(categoryIndex, itemIndex, 'name', event.target.value)}
                            />
                          </label>
                        ) : (
                          <h3>{item.name}</h3>
                        )}
                        {isAdmin ? (
                          <label className="admin-field product-price-field">
                            <span>מחיר</span>
                            <input
                              className="edit-input edit-price"
                              value={item.price}
                              onChange={(event) => updateItemField(categoryIndex, itemIndex, 'price', event.target.value)}
                            />
                          </label>
                        ) : (
                          <span>{item.price}</span>
                        )}
                      </div>
                      {isAdmin ? (
                        <label className="admin-field description-field">
                          <span>תיאור המוצר</span>
                          <textarea
                            className="edit-textarea"
                            value={item.description}
                            onChange={(event) => updateItemField(categoryIndex, itemIndex, 'description', event.target.value)}
                          />
                        </label>
                      ) : (
                        <p>{item.description}</p>
                      )}

                      {isAdmin && (
                        <div className="item-actions">
                          <button
                            type="button"
                            className={`spicy-button ${item.spicy ? 'active' : ''}`}
                            onClick={() => toggleItemSpicy(categoryIndex, itemIndex)}
                          >
                            {item.spicy ? '🌶 חריף' : 'לא חריף'}
                          </button>
                          <button
                            type="button"
                            aria-label="הזז מוצר למעלה"
                            title="הזז למעלה"
                            onClick={() => moveItem(categoryIndex, itemIndex, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label="הזז מוצר למטה"
                            title="הזז למטה"
                            onClick={() => moveItem(categoryIndex, itemIndex, 1)}
                          >
                            ↓
                          </button>
                          <button type="button" className="danger-button" onClick={() => deleteItem(categoryIndex, itemIndex)}>
                            מחק
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
      </main>

      {categoryToDelete !== null && menuCategories[categoryToDelete] && (
        <div
          className="confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-category-title"
          onClick={() => setCategoryToDelete(null)}
        >
          <div className="confirm-panel" onClick={(event) => event.stopPropagation()}>
            <div className="confirm-icon" aria-hidden="true">!</div>
            <h2 id="delete-category-title">למחוק את הקטגוריה?</h2>
            <p>
              הקטגוריה „{menuCategories[categoryToDelete].title}” וכל המוצרים שבתוכה יימחקו.
            </p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" onClick={() => setCategoryToDelete(null)}>
                ביטול
              </button>
              <button type="button" className="confirm-delete" onClick={confirmDeleteCategory}>
                כן, מחק
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedItem && (
        <div className="detail-modal" role="dialog" aria-modal="true" aria-label={`פרטי מוצר: ${selectedItem.name}`}>
          <div className="detail-panel">
            <button type="button" className="detail-close" onClick={() => setSelectedItem(null)}>
              ×
            </button>
            <img src={getImage(selectedItem)} alt={selectedItem.name} className="detail-image" />
            <div className="detail-content">
              <h2>{selectedItem.name}</h2>
              <p className="detail-price">{selectedItem.price}</p>
              {selectedItem.spicy && <p className="detail-spicy">🌶 חריף</p>}
              <p>{selectedItem.description}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
